import { definirInterfaz } from './interfaz.js';

/**
 * IRolRepository: Roles y sus acciones (coleccion roles)
 *   listar() -> roles ordenados por codigo
 *   buscarPorCodigos(codigos) -> roles
 *   contarPorCodigos(codigos) -> numero de roles existentes
 *   guardar(codigo, { nombre, acciones }, { session }) -> rol (crea o actualiza)
 */
export default definirInterfaz('IRolRepository', [
    'listar',
    'buscarPorCodigos',
    'contarPorCodigos',
    'guardar',
]);
