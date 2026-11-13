import { Router } from 'express';
import { body, query, validationResult } from 'express-validator';
import { buscarDropped, buscarPorDestinatario } from '../sendgrid/logs.js';
import { estadoSupresion, quitarDeSupresion, quitarDeListaSupresion } from '../sendgrid/supresiones.js';
import { facturasAfectadas } from '../notificaciones/porCorreo.js';
import { listarReenvios, marcarReenvio } from '../reenvios/reenvios.js';
import { revisarReenviosAhora } from '../reenvios/watcher.js';
import { permitir } from '../auth/permisos.js';

const router = Router();

const hayErrores = (req, res) => {
    const errores = validationResult(req);
    if (errores.isEmpty()) {
        return false;
    }
    res.status(400).json({ errores: errores.array() });
    return true;
};

// POST /api/dropped/consultar  body: { desde?, hasta?, destinatarios?: string[] }
// Consulta en vivo los envios dropped de SendGrid (solo lectura). Todos los filtros son opcionales;
// desde/hasta: dias de Colombia YYYY-MM-DD (inclusivos), dentro de los 30 dias de SendGrid.
router.post(
    '/consultar',
    body(['desde', 'hasta']).optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/).isISO8601({ strict: true })
        .withMessage('Fecha invalida; use YYYY-MM-DD'),
    body('destinatarios').default([]).isArray({ max: 50 }).withMessage('destinatarios debe ser una lista de maximo 50'),
    body('destinatarios.*').isString().trim().isLength({ min: 1, max: 254 }),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const { desde, hasta, destinatarios } = req.body;
            res.json(await buscarDropped({ desde, hasta, destinatarios }));
        } catch (err) {
            console.error('❌', err.message, err.detalle ?? '');
            res.status(err.status ?? 500).json({ mensaje: err.message, detalle: err.detalle ?? null });
        }
    }
);

// POST /api/dropped/trazabilidad  body: { email, desde?, hasta? }
// Solo lectura: estado actual del correo en las listas de supresion y todos sus envios del rango
// (cualquier estado) para ver si SendGrid lo esta entregando, rechazando o descartando.
router.post(
    '/trazabilidad',
    body('email').isString().trim().isEmail().withMessage('Indique un correo valido'),
    body(['desde', 'hasta']).optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/).isISO8601({ strict: true })
        .withMessage('Fecha invalida; use YYYY-MM-DD'),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const { email, desde, hasta } = req.body;
            const [supresion, envios] = await Promise.all([
                estadoSupresion(email),
                buscarPorDestinatario({ email, desde, hasta }),
            ]);
            res.json({ email, supresion, ...envios });
        } catch (err) {
            console.error('❌', err.message, err.detalle ?? '');
            res.status(err.status ?? 500).json({ mensaje: err.message, detalle: err.detalle ?? null });
        }
    }
);

// POST /api/dropped/facturas-afectadas  body: { email, desde, hasta, nits?: string[] }
// Solo lectura: facturas notificadas al correo (dbo.spNotificacionesPorCorreo en cada base activa, o en
// las de nits) y como terminaron en SendGrid, para saber cuales reenviar. Rango maximo 31 dias.
router.post(
    '/facturas-afectadas',
    body('email').isString().trim().isEmail().withMessage('Indique un correo valido'),
    body(['desde', 'hasta']).isString().matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Desde y hasta son obligatorias (YYYY-MM-DD)'),
    body('nits').default([]).isArray({ max: 50 }),
    body('nits.*').isString().trim().matches(/^\d{1,15}$/),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const { email, desde, hasta, nits } = req.body;
            res.json(await facturasAfectadas({ email, desde, hasta, nits }));
        } catch (err) {
            console.error('❌', err.message, err.detalle ?? '');
            res.status(err.status ?? 500).json({ mensaje: err.message, detalle: err.detalle ?? null });
        }
    }
);

// POST /api/dropped/reenviar  body: { email, facturas: [{ nit, id, factura? }] }
// ESCRIBE en la base del cliente: deja Status = 0 en esas notificaciones (dbo.spMarcarReenvioNotificaciones)
// para que facturacion las vuelva a enviar, y crea su seguimiento (watcher de reenvios).
// Se niega (409) si el correo sigue en la lista de supresion de SendGrid.
router.post(
    '/reenviar',
    permitir('reenvios.administrar'),
    body('email').isString().trim().isEmail().withMessage('Indique un correo valido'),
    body('facturas').isArray({ min: 1, max: 2000 }).withMessage('Indique entre 1 y 2000 facturas'),
    body('facturas.*.nit').isString().trim().matches(/^\d{1,15}$/),
    body('facturas.*.id').isInt({ min: 1 }).toInt(),
    body('facturas.*.factura').optional({ values: 'null' }).isString().trim().isLength({ max: 50 }),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const { email, facturas } = req.body;
            const resultado = await marcarReenvio({ email, facturas, usuario: req.usuario?.email });
            revisarReenviosAhora();
            res.json(resultado);
        } catch (err) {
            console.error('❌', err.message, err.detalle ?? '');
            res.status(err.status ?? 500).json({ mensaje: err.message, detalle: err.detalle ?? null });
        }
    }
);

// GET /api/dropped/reenvios?email=  -> seguimiento de los reenvios del correo
router.get('/reenvios', query('email').isString().trim().isEmail(), async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        res.json({ reenvios: await listarReenvios(req.query.email) });
    } catch (err) {
        console.error('❌', err.message);
        res.status(500).json({ mensaje: err.message });
    }
});

// POST /api/dropped/quitar-supresion  body: { destinatarios: [{ email, motivos: string[] }] }
// Quita los correos de las listas de supresion de SendGrid segun el motivo del dropped
// (Bounced Address -> bounces, Invalid -> invalid_emails). No reenvia los correos descartados.
const validarYQuitarSupresion = [
    permitir('supresiones.administrar'),
    body('destinatarios').isArray({ min: 1, max: 1000 }).withMessage('Indique entre 1 y 1000 destinatarios'),
    body('destinatarios.*.email').isString().trim().isEmail().withMessage('Correo invalido'),
    body('destinatarios.*.motivos').isArray({ min: 1, max: 10 }),
    // Los motivos sin lista en LISTAS_SUPRESION (ej. Unsubscribed) se devuelven como omitidos
    body('destinatarios.*.motivos.*').isString().isLength({ min: 1, max: 60 }),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const resultado = await quitarDeSupresion(req.body.destinatarios);
            console.log(`🧹 Quitados de supresion por ${req.usuario?.email ?? 'usuario'}: ${resultado.quitados.length}`);
            res.json(resultado);
        } catch (err) {
            console.error('❌', err.message, err.detalle ?? '');
            res.status(err.status ?? 500).json({ mensaje: err.message, detalle: err.detalle ?? null });
        }
    }
];

router.post('/quitar-supresion', ...validarYQuitarSupresion);
// Los dropped se procesan por motivo para elegir la lista de supresion correspondiente.
router.delete('/supresiones/dropped', ...validarYQuitarSupresion);

// DELETE /api/dropped/supresiones/:lista  body: { emails: string[] }
const quitarDeLista = (lista) => [
    permitir('supresiones.administrar'),
    body('emails').isArray({ min: 1, max: 1000 }).withMessage('Indique entre 1 y 1000 correos'),
    body('emails.*').isString().trim().isEmail().withMessage('Correo invalido'),
    async (req, res) => {
        if (hayErrores(req, res)) return;
        try {
            res.json(await quitarDeListaSupresion(lista, req.body.emails));
        } catch (err) {
            console.error(err.message);
            res.status(err.status ?? 500).json({ mensaje: err.message });
        }
    }
];
router.delete('/supresiones/bounces', ...quitarDeLista('bounces'));
router.delete('/supresiones/blocks', ...quitarDeLista('blocks'));
router.delete('/supresiones/invalid_emails', ...quitarDeLista('invalid_emails'));

export default router;
