import { IRolesRepository } from '../interfaces/rolesRepository.js';
import { guardarConAuditoria } from '../core/cambiosAuditoria.js';
import { exigirSesion } from './sesionEscritura.js';
export class RolesRepository extends IRolesRepository {
    constructor(modelo) { super(); this.modelo = modelo; }
    listar() { return this.modelo.find().sort({ codigo: 1 }).lean(); }
    buscarPorCodigos(codigos, session) {
        return this.modelo.find({ codigo: { $in: codigos } }).session(session ?? null).lean();
    }
    crearSemilla({ codigo, nombre, acciones }, session) {
        exigirSesion(session);
        return this.modelo.updateOne({ codigo }, { $setOnInsert: { codigo, nombre, acciones } }, {
            session, upsert: true, runValidators: true,
        });
    }
    guardar({ codigo, nombre, acciones }, session) {
        exigirSesion(session);
        return guardarConAuditoria(this.modelo, { codigo }, { $set: { nombre, acciones } }, {
            session, upsert: true, returnDocument: 'after', runValidators: true,
        });
    }
}
