import { Router } from 'express';
import { body, validationResult } from 'express-validator';
import { consultarLogs, buscarFacturasVarias } from '../sendgrid/logs.js';
import { buscarEmpresaPorNit } from '../empresas/empresas.js';

const router = Router();

const validarNit = (opcional = false) => {
    const campo = body('nit');
    return (opcional ? campo.optional() : campo).isString().trim().matches(/^\d{1,15}$/);
};

const responderError = (res, err) => {
    console.error('❌', err.message, err.detalle ?? '');
    res.status(err.status ?? 500).json({
        mensaje: err.message,
        detalle: err.detalle ?? null,
    });
};

const hayErrores = (req, res) => {
    const errores = validationResult(req);
    if (errores.isEmpty()) {
        return false;
    }
    res.status(400).json({ errores: errores.array() });
    return true;
};

// POST /api/sendgrid/logs  body: { query: string, limit?: number }
router.post(
    '/logs',
    body('query').isString().notEmpty(),
    body('limit').optional().isInt({ min: 1, max: 1000 }).toInt(),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            res.json(await consultarLogs(req.body));
        } catch (err) {
            responderError(res, err);
        }
    }
);

// POST /api/sendgrid/facturas  body: { nits: string[], facturas?: string[], limit?: number }
// Tambien acepta { nit, factura? } (un solo valor). Cada NIT debe ser de una base configurada
// en la auditoria (coleccion basesauditoria). limit aplica a cada consulta a SendGrid.
router.post(
    '/facturas',
    body('nits').default([]).isArray({ max: 20 }).withMessage('nits debe ser una lista de maximo 20'),
    body('nits.*').isString().trim().matches(/^\d{1,15}$/),
    validarNit(true),
    body('facturas').default([]).isArray({ max: 50 }).withMessage('facturas debe ser una lista de maximo 50'),
    body('facturas.*').isString().trim().matches(/^[A-Za-z0-9-]+$/),
    body('factura').optional().isString().trim().matches(/^[A-Za-z0-9-]+$/),
    body('limit').optional().isInt({ min: 1, max: 1000 }).toInt(),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        const { nit, factura, limit } = req.body;
        const nits = [...new Set([...req.body.nits, ...(nit ? [nit] : [])])];
        const facturas = [...new Set([...req.body.facturas, ...(factura ? [factura] : [])])];
        if (nits.length === 0) {
            return res.status(400).json({ mensaje: 'Indique al menos un NIT' });
        }

        try {
            const empresas = await Promise.all(nits.map(buscarEmpresaPorNit));
            const faltantes = nits.filter((_, i) => !empresas[i]);
            if (faltantes.length) {
                return res.status(404).json({ mensaje: `NIT no configurados en las bases: ${faltantes.join(', ')}` });
            }

            const datos = await buscarFacturasVarias({ nits, facturas, limit });
            res.json({ empresas, ...datos });
        } catch (err) {
            responderError(res, err);
        }
    }
);

export default router;
