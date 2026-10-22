import { INDIGO_CONFIG } from '../env/env.js';
import { getPool } from './sql.js';
import { conectarMongo } from './mongo.js';
import BaseAuditoria from '../models/baseAuditoria.js';
import { iniciarSincronizacionAutomatica } from '../auditoria/sincronizar.js';

const PORT = INDIGO_CONFIG.Port;
const UrlProductions = INDIGO_CONFIG.UrlProduction

// Abre los pools de las bases SQL configuradas; si alguna falla se informa y el servidor sigue
const conectarBasesSql = async () => {
    const bases = await BaseAuditoria.find({ activo: true }, 'baseDatos').lean();
    const resultados = await Promise.allSettled(bases.map((b) => getPool(b.baseDatos)));

    resultados.forEach((r, i) => {
        if (r.status === 'fulfilled') {
            console.log(`✅ Conectado a SQL Server: ${bases[i].baseDatos}`)
        } else {
            console.error(`❌ Error de conexión a ${bases[i].baseDatos}:`, r.reason.message);
        }
    });
    if (bases.length === 0) {
        console.log('ℹ️  No hay bases SQL configuradas para la auditoría (pantalla Eventos de rechazos > Bases)');
    }
};

// Conecta a MongoDB (obligatorio) y a las bases SQL configuradas en basesauditoria
const conexion = async (server) => {
    try {
        await conectarMongo();
        console.log(`✅ Conectado a MongoDB: ${INDIGO_CONFIG.mongo.dbName}`)
    } catch (err) {
        console.error('❌ Error de conexión a MongoDB:', err.message);
        process.exit(1);
    }

    await conectarBasesSql();

    server.listen(PORT, () => {

        console.log(`🚀 Servidor en ${UrlProductions}${PORT}`)
        iniciarSincronizacionAutomatica();
    });
};

export default conexion;
