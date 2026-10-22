import { verificarToken } from '../auth/token.js';
import { COOKIE_SESION, borrarCookieSesion } from '../auth/cookie.js';

// Exige la cookie de sesion con un JWT cifrado valido
const autenticar = async (req, res, next) => {
    const token = req.cookies?.[COOKIE_SESION];

    if (!token) {
        return res.status(401).json({ mensaje: 'No hay sesión iniciada' });
    }

    try {
        const { id, correo } = await verificarToken(token);
        req.usuario = { id, correo };
        next();
    } catch (err) {
        borrarCookieSesion(res);
        const vencido = err.code === 'ERR_JWT_EXPIRED';
        res.status(401).json({ mensaje: vencido ? 'La sesión venció' : 'Sesión inválida' });
    }
};

export default autenticar;
