/** Contrato de persistencia de roles. Las escrituras exigen ClientSession. */
export class IRolesRepository {
    listar() { throw new Error('Implementar listar'); }
    buscarPorCodigos(codigos, session) { throw new Error('Implementar buscarPorCodigos'); }
    crearSemilla(datos, session) { throw new Error("Implementar crearSemilla"); }
    guardar(datos, session) { throw new Error('Implementar guardar'); }
}
