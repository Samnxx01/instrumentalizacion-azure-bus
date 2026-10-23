import { IUsuariosRepository } from '../interfaces/usuariosRepository.js';
import { guardarConAuditoria } from '../core/cambiosAuditoria.js';
import { exigirSesion } from './sesionEscritura.js';
export class UsuariosRepository extends IUsuariosRepository {
    constructor(modelo) { super(); this.modelo = modelo; }
    existeConRol(codigo, session) {
        return this.modelo.exists({ roles: codigo }).session(session);
    }
    candidatosSemilla(session) {
        return this.modelo.find().select('_id').sort({ _id: 1 }).limit(2).session(session).lean();
    }
    agregarRol(id, codigo, session) {
        exigirSesion(session);
        return this.modelo.updateOne({ _id: id }, { $addToSet: { roles: codigo } }, { session, runValidators: true });
    }
    listar() { return this.modelo.find().sort({ correo: 1 }).lean(); }
    buscarPorId(id, session) { return this.modelo.findById(id).session(session ?? null).lean(); }
    buscarPorCorreo(correo) { return this.modelo.findOne({ correo }).select('+contrasena'); }
    contar() { return this.modelo.estimatedDocumentCount(); }
    async crear({ correo, contrasena }, session) {
        exigirSesion(session);
        const [usuario] = await this.modelo.create([{ correo, contrasena }], { session });
        return usuario;
    }
    asignarRoles(id, roles, session) {
        exigirSesion(session);
        return guardarConAuditoria(this.modelo, { _id: id }, { $set: { roles } }, {
            session, returnDocument: 'after', runValidators: true,
        });
    }
}
