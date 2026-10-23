import { Router } from 'express';
import mongoose from 'mongoose';
import { INDIGO_CONFIG } from '../env/env.js';
import { estadoPoolsSql } from '../conexion/sql.js';
import { estadoWatcherEnMemoria } from '../auditoria/watcher.js';
import { estadoLimpiezaEnMemoria } from '../auditoria/limpieza.js';
import EstadoSendgridRepository from '../repositories/EstadoSendgridRepository.js';
import EstadoServiciosRepository from '../repositories/EstadoServiciosRepository.js';
import IEstadoServiciosRepository from '../interfaces/IEstadoServiciosRepository.js';
import { verificar } from '../interfaces/interfaz.js';
import EstadoServiciosService from '../services/EstadoServiciosService.js';
import { crearEstadoServiciosController } from '../controllers/estadoServiciosController.js';
const sendgrid = new EstadoSendgridRepository(() => INDIGO_CONFIG.sendgridApiKey);
const repository = verificar(new EstadoServiciosRepository({
    sendgrid: () => sendgrid.obtener(),
    mongo: () => mongoose.connection.readyState,
    sql: estadoPoolsSql,
    watcher: estadoWatcherEnMemoria,
    limpieza: estadoLimpiezaEnMemoria,
    uptime: () => process.uptime(),
    configuracion: () => ({
        sendgrid: Boolean(INDIGO_CONFIG.sendgridApiKey),
        newrelic: Boolean(INDIGO_CONFIG.newRelic.apiKey && INDIGO_CONFIG.newRelic.account),
        servicebus: Boolean(INDIGO_CONFIG.Colas && INDIGO_CONFIG.magicaSecret),
    }),
}), IEstadoServiciosRepository);
const router = Router();
router.get('/', crearEstadoServiciosController(new EstadoServiciosService(repository)));
export default router;
