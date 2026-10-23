import { manejar } from './errorHttp.js';
export function crearRolesController(service, { revelarId, ofuscarId }) {
    const rolDto = r => ({ codigo: r.codigo, nombre: r.nombre, acciones: r.acciones ?? [] });
    const usuarioDto = u => ({ id: ofuscarId(u._id), correo: u.correo, roles: u.roles ?? [] });
    return {
        acciones: manejar(async (req, res) => res.json({ acciones: service.listarAcciones() })),
        listar: manejar(async (req, res) => res.json({ roles: (await service.listar()).map(rolDto) })),
        guardar: manejar(async (req, res) => res.json({ rol: rolDto(await service.guardar(req.params.codigo, req.body)) })),
        usuarios: manejar(async (req, res) => res.json({ usuarios: (await service.listarUsuarios()).map(usuarioDto) })),
        asignar: manejar(async (req, res) => res.json({ usuario: usuarioDto(await service.asignarRoles(revelarId(req.params.id), req.body?.roles)) })),
    };
}
