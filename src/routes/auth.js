import { Router } from 'express';
import { body, validationResult } from 'express-validator';
import Usuario from '../models/usuario.js';
import { generarToken } from '../auth/token.js';
import { guardarCookieSesion, borrarCookieSesion } from '../auth/cookie.js';
import autenticar from '../middlewares/autenticar.js';

const router = Router();

// POST /api/auth/login  body: { correo: string, contrasena: string }
// El token va en la cookie HttpOnly 'sesion'; no se devuelve en el body
router.post(
    '/login',
    // Igual que el modelo: solo trim + minusculas
    body('correo').trim().toLowerCase().isEmail(),
    body('contrasena').isString().notEmpty(),
    async (req, res) => {
        const errores = validationResult(req);
        if (!errores.isEmpty()) {
            return res.status(400).json({ errores: errores.array() });
        }

        try {
            const { correo, contrasena } = req.body;
            const usuario = await Usuario.findOne({ correo }).select('+contrasena');

            // Mismo mensaje si no existe el correo o la contraseña no coincide
            if (!usuario || !(await usuario.compararContrasena(contrasena))) {
                return res.status(401).json({ mensaje: 'Correo o contraseña incorrectos' });
            }

            const { token, expiraEn } = await generarToken(usuario);
            guardarCookieSesion(res, token, expiraEn);
            res.json({ usuario, expiraEn });
        } catch (err) {
            console.error('❌', err.message);
            res.status(500).json({ mensaje: err.message });
        }
    }
);

// POST /api/auth/registro  body: { correo: string, contrasena: string }
// Solo crea el usuario (contraseña cifrada con bcrypt); no inicia sesion
router.post(
    '/registro',
    body('correo').trim().toLowerCase().isEmail().withMessage('Correo invalido'),
    body('contrasena').isString().isLength({ min: 8 }).withMessage('La contraseña debe tener al menos 8 caracteres'),
    async (req, res) => {
        const errores = validationResult(req);
        if (!errores.isEmpty()) {
            return res.status(400).json({ errores: errores.array() });
        }

        try {
            const { correo, contrasena } = req.body;
            const usuario = await Usuario.create({ correo, contrasena });
            res.status(201).json({ usuario });
        } catch (err) {
            if (err.code === 11000) {
                return res.status(409).json({ mensaje: 'Ya existe un usuario con ese correo' });
            }
            if (err.name === 'ValidationError') {
                return res.status(400).json({ mensaje: Object.values(err.errors).map((e) => e.message).join(', ') });
            }
            console.error('❌', err.message);
            res.status(500).json({ mensaje: err.message });
        }
    }
);

// GET /api/auth/sesion  -> usuario de la sesion actual (401 si no hay)
router.get('/sesion', autenticar, (req, res) => {
    res.json({ usuario: req.usuario });
});

// POST /api/auth/logout  -> borra la cookie de sesion
router.post('/logout', (req, res) => {
    borrarCookieSesion(res);
    res.status(204).end();
});

export default router;
