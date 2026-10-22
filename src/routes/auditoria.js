import { Router } from 'express';
import { body, param, validationResult } from 'express-validator';
import { sincronizarAuditoria } from '../auditoria/sincronizar.js';
import { consultarAuditoria } from '../auditoria/consultar.js';
import { exportarAuditoria } from '../auditoria/exportar.js';
import { actualizarBase, crearBase, eliminarBase, listarBases } from '../auditoria/bases.js';
import { ESTADOS_AUDITADOS } from '../auditoria/estados.js';

const router = Router();

const hayErrores = (req, res) => {
    const errores = validationResult(req);
    if (errores.isEmpty()) {
        return false;
    }
    res.status(400).json({ errores: errores.array() });
    return true;
};

const responderError = (res, err) => {
    if (err.code === 11000) {
        const mensaje = err.keyPattern?.nit
            ? `El NIT ${err.keyValue?.nit} ya esta configurado en otra base`
            : `La base ${err.keyValue?.baseDatos ?? ''} ya esta configurada`;
        return res.status(409).json({ mensaje });
    }
    if (err.name === 'ValidationError') {
        return res.status(400).json({ mensaje: Object.values(err.errors).map((e) => e.message).join(', ') });
    }
    console.error('❌', err.message, err.detalle ?? '');
    res.status(err.status ?? 500).json({
        mensaje: err.message,
        detalle: err.detalle ?? null,
    });
};

// Lista opcional de valores; cada uno debe cumplir la expresion
const validarLista = (campo, patron, max = 100) => [
    body(campo).optional().isArray({ max }).withMessage(`${campo} debe ser una lista de maximo ${max}`),
    body(`${campo}.*`).isString().trim().matches(patron),
];

const validarNits = validarLista('nits', /^\d{1,15}$/);

const validarFecha = (campo) => body(campo).matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Use YYYY-MM-DD')
    .custom((valor) => !Number.isNaN(new Date(`${valor}T00:00:00Z`).getTime())).withMessage('Fecha invalida');

// Filtros de rechazos; listas vacias = sin filtro. desde/hasta son YYYY-MM-DD en hora Colombia
const validarFiltros = [
    ...validarNits,
    ...validarLista('facturas', /^[A-Za-z0-9-]+$/, 500),
    body('estados').optional().isArray({ max: ESTADOS_AUDITADOS.length }),
    body('estados.*').isIn(ESTADOS_AUDITADOS),
    body('pendientes').optional().isBoolean().toBoolean(),
    body(['desde', 'hasta']).optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/),
];

const filtrosDe = ({ nits, facturas, estados, pendientes, desde, hasta }) =>
    ({ nits, facturas, estados, pendientes, desde, hasta });

// POST /api/sendgrid/auditoria
// body: { nits?: [], facturas?: [], estados?: [], pendientes?, desde?, hasta?, pagina?, porPagina? }
// Rechazos guardados en Mongo (auditresponsesend), paginados (5 por pagina por defecto)
router.post(
    '/',
    validarFiltros,
    body('pagina').optional().isInt({ min: 1 }).toInt(),
    body('porPagina').optional().isInt({ min: 1, max: 100 }).toInt(),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const { pagina, porPagina } = req.body;
            res.json(await consultarAuditoria({ ...filtrosDe(req.body), pagina, porPagina }));
        } catch (err) {
            responderError(res, err);
        }
    }
);

// POST /api/sendgrid/auditoria/exportar  body: mismos filtros, sin paginacion
// Todos los rechazos de la busqueda (maximo 50000); el frontend arma el Excel o el PDF
router.post('/exportar', validarFiltros, async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        res.json({ registros: await exportarAuditoria(filtrosDe(req.body)) });
    } catch (err) {
        responderError(res, err);
    }
});

// POST /api/sendgrid/auditoria/sincronizar  body: { nits?: string[] }
// Trae de SendGrid los deferred/bounced/blocked/dropped; sin nits sincroniza todas las bases activas
router.post(
    '/sincronizar',
    validarNits,
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            res.json({ resultados: await sincronizarAuditoria({ nits: req.body.nits }) });
        } catch (err) {
            responderError(res, err);
        }
    }
);

// Bases de Azure SQL a auditar (coleccion basesauditoria)
const validarBase = [
    body('baseDatos').isString().trim().matches(/^[A-Za-z0-9_-]+$/)
        .withMessage('Nombre de base invalido: solo letras, numeros, - y _'),
    validarFecha('fechaInicial'),
    body('activo').optional().isBoolean().toBoolean(),
];

// GET /api/sendgrid/auditoria/bases
router.get('/bases', async (req, res) => {
    try {
        res.json({ bases: await listarBases() });
    } catch (err) {
        responderError(res, err);
    }
});

// POST /api/sendgrid/auditoria/bases  body: { baseDatos, fechaInicial, activo? }
// Lee la empresa de INEMPRESU de la base; si no conecta, responde 400
router.post('/bases', validarBase, async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        res.status(201).json({ base: await crearBase(req.body) });
    } catch (err) {
        responderError(res, err);
    }
});

// PUT /api/sendgrid/auditoria/bases/:id  body: { baseDatos, fechaInicial, activo? }
router.put('/bases/:id', param('id').isMongoId(), validarBase, async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        const base = await actualizarBase(req.params.id, req.body);
        if (!base) {
            return res.status(404).json({ mensaje: 'La base no existe' });
        }
        res.json({ base });
    } catch (err) {
        responderError(res, err);
    }
});

// DELETE /api/sendgrid/auditoria/bases/:id  (los rechazos ya guardados se conservan)
router.delete('/bases/:id', param('id').isMongoId(), async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        if (!(await eliminarBase(req.params.id))) {
            return res.status(404).json({ mensaje: 'La base no existe' });
        }
        res.status(204).end();
    } catch (err) {
        responderError(res, err);
    }
});

export default router;
