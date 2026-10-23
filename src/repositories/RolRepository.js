import Rol from '../models/rol.js';
import IRolRepository from '../interfaces/IRolRepository.js';

export default class RolRepository extends IRolRepository {
    listar() {
        return Rol.find().sort({ codigo: 1 }).lean();
    }

    buscarPorCodigos(codigos) {
        return codigos?.length ? Rol.find({ codigo: { $in: codigos } }).lean() : Promise.resolve([]);
    }

    contarPorCodigos(codigos) {
        return Rol.countDocuments({ codigo: { $in: codigos } });
    }

    guardar(codigo, { nombre, acciones }, { session } = {}) {
        return Rol.findOneAndUpdate(
            { codigo },
            { $set: { nombre, acciones } },
            { upsert: true, returnDocument: 'after', runValidators: true, session },
        ).lean();
    }
}
