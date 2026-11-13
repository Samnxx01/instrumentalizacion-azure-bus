import { Router } from 'express';
import { permitir } from '../auth/permisos.js';
import { revelarId, ofuscarId } from '../auth/ids.js';
import { rolesService } from '../conexion/seguridad.js';
import { param, validationResult } from 'express-validator';
import { crearRolesController } from '../controllers/rolesController.js';
const router = Router();
const controller = crearRolesController(rolesService, { revelarId, ofuscarId });
router.get('/acciones', permitir('roles.administrar'), controller.acciones);
router.get('/usuarios/catalogo', permitir('usuarios.administrar'), controller.catalogo);
router.get('/usuarios', permitir('usuarios.administrar'), controller.usuarios);
router.put('/usuarios/:id', permitir('usuarios.administrar'), controller.asignar);
router.get('/', permitir('roles.administrar'), controller.listar);
router.post('/', permitir('roles.administrar'), controller.guardar);
router.put('/:id', permitir('roles.administrar'), param('id').custom(valor => revelarId(valor) !== null), (req, res, next) => {
    if (!validationResult(req).isEmpty()) return res.status(400).json({ mensaje: 'Id de rol invalido' });
    next();
}, controller.guardar);
export default router;
