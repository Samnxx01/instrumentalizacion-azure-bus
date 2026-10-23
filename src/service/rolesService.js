import { ErrorAplicacion } from './errorAplicacion.js';
/** @param {import('../interfaces/rolesRepository.js').IRolesRepository} rolesRepository */
export class RolesService {
    constructor(rolesRepository, usuariosRepository, sesionEscritura, acciones) {
        this.roles = rolesRepository;
        this.usuarios = usuariosRepository;
        this.sesion = sesionEscritura;
        this.acciones = acciones;
    }
    async sembrarAdministrador() {
        return this.sesion.ejecutar(async session => {
            const codigo = 'ADMINISTRADOR';
            await this.roles.crearSemilla({ codigo, nombre: 'Administrador', acciones: [...this.acciones] }, session);
            if (await this.usuarios.existeConRol(codigo, session)) return { asignado: false };
            const candidatos = await this.usuarios.candidatosSemilla(session);
            if (candidatos.length === 0) return { asignado: false };
            if (candidatos.length > 1) {
                throw new ErrorAplicacion(409, 'Hay varios usuarios registrados. Indique a cual asignar ADMINISTRADOR antes de ejecutar la semilla');
            }
            await this.usuarios.agregarRol(candidatos[0]._id, codigo, session);
            return { asignado: true };
        });
    }
    listarAcciones() { return [...this.acciones]; }
    listar() { return this.roles.listar(); }
    listarUsuarios() { return this.usuarios.listar(); }
    async accionesDe(codigos) {
        if (!codigos?.length) return [];
        const roles = await this.roles.buscarPorCodigos(codigos);
        return [...new Set(roles.flatMap(rol => rol.acciones ?? []))];
    }
    async guardar(codigo, datos) {
        const { nombre, acciones } = datos ?? {};
        if (!/^[A-Z][A-Z0-9_]{1,39}$/.test(codigo) || typeof nombre !== 'string' || !nombre.trim() || nombre.length > 80 || !Array.isArray(acciones) || acciones.some(a => !this.acciones.includes(a))) {
            throw new ErrorAplicacion(400, 'Rol o acciones invalidos');
        }
        return this.sesion.ejecutar(session => this.roles.guardar({ codigo, nombre: nombre.trim(), acciones: [...new Set(acciones)] }, session));
    }
    async asignarRoles(id, roles) {
        if (!id || !Array.isArray(roles) || roles.some(r => typeof r !== 'string')) throw new ErrorAplicacion(400, 'Usuario o roles invalidos');
        const codigos = [...new Set(roles)];
        return this.sesion.ejecutar(async session => {
            const existentes = await this.roles.buscarPorCodigos(codigos, session);
            if (existentes.length !== codigos.length) throw new ErrorAplicacion(400, 'Hay roles inexistentes');
            const usuario = await this.usuarios.asignarRoles(id, codigos, session);
            if (!usuario) throw new ErrorAplicacion(404, 'Usuario inexistente');
            return usuario;
        });
    }
}
