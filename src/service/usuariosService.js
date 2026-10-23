import { ErrorAplicacion } from './errorAplicacion.js';
/** Persistencia inyectada mediante IUsuariosRepository e ISesionEscritura. */
export class UsuariosService {
    constructor(usuariosRepository, rolesService, sesionEscritura, generarToken) {
        this.usuarios = usuariosRepository;
        this.roles = rolesService;
        this.sesion = sesionEscritura;
        this.generarToken = generarToken;
    }
    async permitePrimerRegistro() { return (await this.usuarios.contar()) === 0; }
    async registrar({ correo, contrasena }) {
        return this.sesion.ejecutar(session => this.usuarios.crear({ correo, contrasena }, session));
    }
    async iniciarSesion({ correo, contrasena }) {
        const usuario = await this.usuarios.buscarPorCorreo(correo);
        if (!usuario || !(await usuario.compararContrasena(contrasena))) throw new ErrorAplicacion(401, 'Correo o contrasena incorrectos');
        const credenciales = await this.generarToken(usuario);
        return { ...credenciales, usuario, acciones: await this.roles.accionesDe(usuario.roles) };
    }
    async obtenerSesion(id) {
        const usuario = await this.usuarios.buscarPorId(id);
        if (!usuario) throw new ErrorAplicacion(401, 'Usuario inexistente');
        return { id, correo: usuario.correo, roles: usuario.roles ?? [], acciones: await this.roles.accionesDe(usuario.roles) };
    }
}
