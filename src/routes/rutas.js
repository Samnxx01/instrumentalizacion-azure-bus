import { Router } from 'express';
import { body, param, validationResult } from 'express-validator';
import RutaSeguridad from '../models/rutaSeguridad.js';
import AccessType from '../models/accessType.js';
import autenticar from '../middlewares/autenticar.js';
import { moverRuta, normalizarOrden, siguienteOrden } from '../rutas/orden.js';

const router = Router();

const aDto = (r) => ({
    id: r._id,
    path: r.path,
    componente: r.componente,
    titulo: r.titulo ?? null,
    orden: r.orden,
    activo: r.activo,
    accessType: r.accessType && { id: r.accessType._id, codigo: r.accessType.codigo, nombre: r.accessType.nombre },
});

const listar = (filtro) => RutaSeguridad.find(filtro)
    .populate('accessType', 'codigo nombre')
    .sort({ orden: 1, path: 1 })
    .lean();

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
        const mensaje = err.keyPattern?.componente
            ? `El componente ${err.keyValue?.componente} ya está asignado a otra ruta`
            : `Ya existe una ruta con el path ${err.keyValue?.path ?? ''}`.trim();
        return res.status(409).json({ mensaje });
    }
    if (err.name === 'ValidationError') {
        return res.status(400).json({ mensaje: Object.values(err.errors).map((e) => e.message).join(', ') });
    }
    console.error('❌', err.message);
    res.status(500).json({ mensaje: err.message });
};

// '/Facturas/' -> '/facturas' (el enrutador no distingue mayusculas ni la / final)
const normalizarPath = (path) => path.toLowerCase().replace(/\/+$/, '') || '/';

// El orden no se recibe: lo asigna el backend (ver src/rutas/orden.js)
const validarRuta = [
    body('path').isString().trim().customSanitizer(normalizarPath)
        .matches(/^\/[a-z0-9\-_/:]*$/).withMessage('El path debe empezar con / y solo usar letras, numeros, - _ / :')
        .not().contains('//').withMessage('El path no puede tener // seguidos'),
    body('componente').isString().trim().matches(/^[A-Za-z][A-Za-z0-9]*$/)
        .withMessage('Nombre de componente invalido'),
    body('titulo').optional({ values: 'null' }).isString().trim().isLength({ max: 60 }),
    body('accessType').isMongoId().withMessage('Tipo de acceso invalido'),
    body('activo').optional().isBoolean().toBoolean(),
];

const existeAccessType = async (id) => Boolean(await AccessType.exists({ _id: id }));

const datosRuta = ({ path, componente, titulo, accessType, activo }) =>
    ({ path, componente, titulo: titulo || undefined, accessType, activo });

// GET /api/rutas -> rutas activas (publico: el frontend las necesita antes de iniciar sesion)
router.get('/', async (req, res) => {
    try {
        res.json({ rutas: (await listar({ activo: true })).map(aDto) });
    } catch (err) {
        responderError(res, err);
    }
});

// GET /api/rutas/todas -> todas las rutas, incluidas las inactivas (pantalla de configuracion)
router.get('/todas', autenticar, async (req, res) => {
    try {
        res.json({ rutas: (await listar({})).map(aDto) });
    } catch (err) {
        responderError(res, err);
    }
});

// POST /api/rutas  body: { path, componente, titulo?, accessType, activo? }  (queda al final del orden)
router.post('/', autenticar, validarRuta, async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        if (!(await existeAccessType(req.body.accessType))) {
            return res.status(400).json({ mensaje: 'El tipo de acceso no existe en el catalogo' });
        }
        const ruta = await RutaSeguridad.create({ ...datosRuta(req.body), orden: await siguienteOrden() });
        const [creada] = await listar({ _id: ruta._id });
        res.status(201).json({ ruta: aDto(creada) });
    } catch (err) {
        responderError(res, err);
    }
});

// PUT /api/rutas/:id
router.put('/:id', autenticar, param('id').isMongoId(), validarRuta, async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        if (!(await existeAccessType(req.body.accessType))) {
            return res.status(400).json({ mensaje: 'El tipo de acceso no existe en el catalogo' });
        }
        const ruta = await RutaSeguridad.findByIdAndUpdate(req.params.id, datosRuta(req.body), {
            returnDocument: 'after',
            runValidators: true,
        });
        if (!ruta) {
            return res.status(404).json({ mensaje: 'La ruta no existe' });
        }
        const [actualizada] = await listar({ _id: ruta._id });
        res.json({ ruta: aDto(actualizada) });
    } catch (err) {
        responderError(res, err);
    }
});

// DELETE /api/rutas/:id
router.delete('/:id', autenticar, param('id').isMongoId(), async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        const ruta = await RutaSeguridad.findByIdAndDelete(req.params.id);
        if (!ruta) {
            return res.status(404).json({ mensaje: 'La ruta no existe' });
        }
        await normalizarOrden();
        res.status(204).end();
    } catch (err) {
        responderError(res, err);
    }
});

// PATCH /api/rutas/:id/orden  body: { direccion: 'arriba' | 'abajo' }
router.patch(
    '/:id/orden',
    autenticar,
    param('id').isMongoId(),
    body('direccion').isIn(['arriba', 'abajo']).withMessage("La direccion debe ser 'arriba' o 'abajo'"),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const { error, mensaje } = await moverRuta(req.params.id, req.body.direccion);
            if (error) {
                return res.status(error).json({ mensaje });
            }
            res.json({ rutas: (await listar({})).map(aDto) });
        } catch (err) {
            responderError(res, err);
        }
    }
);

export default router;
