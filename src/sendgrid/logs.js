import { INDIGO_CONFIG } from '../env/env.js';

const SENDGRID_LOGS_URL = 'https://api.sendgrid.com/v3/logs';

// Cada consulta tarda ~1 s en SendGrid sin importar el limit; en paralelo se reduce el tiempo total
const CONSULTAS_SIMULTANEAS = 5;
// Reintentos cuando SendGrid responde 429 (demasiadas peticiones)
const MAX_REINTENTOS = 3;
// La razon social del asunto casi nunca cambia; se guarda para no consultarla en cada busqueda
const VIGENCIA_RAZON_SOCIAL_MS = 60 * 60 * 1000;

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

// Espera que pide SendGrid en Retry-After (segundos) o X-RateLimit-Reset (epoch en segundos)
const esperaPorLimite = (respuesta, intento) => {
    const retryAfter = Number(respuesta.headers.get('retry-after'));
    if (retryAfter > 0) {
        return retryAfter * 1000;
    }
    const reset = Number(respuesta.headers.get('x-ratelimit-reset'));
    if (reset > 0) {
        return Math.max(reset * 1000 - Date.now(), 250);
    }
    return 1000 * intento;
};

// Consulta los Email Logs de SendGrid (POST /v3/logs)
// query: filtro de SendGrid, ej: `to_email = "a@b.com" AND status IN ('delivered')`
// limit: cantidad maxima de mensajes (la API no soporta paginacion)
export const consultarLogs = async ({ query, limit = 10 }) => {
    if (!INDIGO_CONFIG.sendgridApiKey) {
        throw new Error('SENDGRID_API_KEY no esta configurada');
    }

    for (let intento = 1; ; intento++) {
        const respuesta = await fetch(SENDGRID_LOGS_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${INDIGO_CONFIG.sendgridApiKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ query, limit }),
        });

        if (respuesta.status === 429 && intento <= MAX_REINTENTOS) {
            await esperar(Math.min(esperaPorLimite(respuesta, intento), 10000));
            continue;
        }

        const datos = await respuesta.json().catch(() => null);

        if (!respuesta.ok) {
            // Incluye el motivo que da SendGrid, ej. 'lower bound must be within the last 30 days'
            const motivo = datos?.errors?.map((e) => e.message).filter(Boolean).join('; ');
            const error = new Error(`Error consultando logs de SendGrid${motivo ? `: ${motivo}` : ''}`);
            error.status = respuesta.status;
            error.detalle = datos;
            throw error;
        }

        return datos;
    }
};

// Escapa un texto para usarlo dentro de un LIKE '...' de SendGrid
// (% y _ son comodines; \ y ' rompen el literal)
export const escaparLike = (texto) => texto.replace(/[\\%_']/g, (c) => `\\${c}`);

// Ejecuta las tareas con un maximo de N a la vez y devuelve sus resultados en orden
const enParalelo = async (tareas, simultaneas = CONSULTAS_SIMULTANEAS) => {
    const resultados = new Array(tareas.length);
    let siguiente = 0;
    const trabajador = async () => {
        while (siguiente < tareas.length) {
            const indice = siguiente++;
            resultados[indice] = await tareas[indice]();
        }
    };
    await Promise.all(Array.from({ length: Math.min(simultaneas, tareas.length) }, trabajador));
    return resultados;
};

// NIT -> { valor, expira }. Guarda la promesa para que consultas simultaneas del mismo NIT
// compartan una sola llamada a SendGrid
const razonesSociales = new Map();

// Razon social exacta como aparece en el asunto de los correos del NIT (null si no hay correos)
const razonSocialDe = (nit) => {
    const guardada = razonesSociales.get(nit);
    if (guardada && guardada.expira > Date.now()) {
        return guardada.valor;
    }

    const valor = consultarLogs({ query: `subject LIKE '${escaparLike(nit)};%'`, limit: 1 })
        .then(({ messages: [muestra] = [] }) => muestra?.subject.split(';')[1] ?? null);
    razonesSociales.set(nit, { valor, expira: Date.now() + VIGENCIA_RAZON_SOCIAL_MS });

    // Si falla o el NIT aun no tiene correos, no se guarda para reintentar en la proxima busqueda
    valor.then((razon) => razon ?? razonesSociales.delete(nit), () => razonesSociales.delete(nit));
    return valor;
};

// Busca envios de facturas electronicas por NIT emisor y, opcionalmente, numero de factura.
// Asunto DIAN: NIT;RazonSocial;NumeroFactura;TipoDocumento;NombreComercial
// SendGrid solo permite LIKE con % al final, por eso se arma el prefijo completo:
// se usa la razon social exacta del NIT y luego se filtra por la factura.
export const buscarFacturas = async ({ nit, factura, limit = 100 }) => {
    const prefijoNit = `${escaparLike(nit)};`;

    if (!factura) {
        return consultarLogs({ query: `subject LIKE '${prefijoNit}%'`, limit });
    }

    const razonSocial = await razonSocialDe(nit);
    if (razonSocial === null) {
        return { messages: [] };
    }

    return consultarLogs({
        query: `subject LIKE '${prefijoNit}${escaparLike(razonSocial)};${escaparLike(factura)};%'`,
        limit,
    });
};

// Varios NIT y, opcionalmente, varias facturas: una consulta por combinacion, porque SendGrid
// no permite LIKE con % en medio ni OR ('binary operator not allowed'). Se hacen de a
// CONSULTAS_SIMULTANEAS a la vez; la razon social de cada NIT se consulta una sola vez.
export const buscarFacturasVarias = async ({ nits, facturas = [], limit = 100 }) => {
    const busquedas = nits.flatMap((nit) =>
        (facturas.length ? facturas.map((factura) => ({ nit, factura })) : [{ nit }]));

    const respuestas = await enParalelo(busquedas.map((b) => () => buscarFacturas({ ...b, limit })));

    const mensajes = new Map();
    respuestas.forEach(({ messages = [] }) =>
        messages.forEach((m) => mensajes.set(`${m.sg_message_id}|${m.status}`, m)));

    const messages = [...mensajes.values()]
        .sort((a, b) => b.sg_message_id_created_at.localeCompare(a.sg_message_id_created_at));
    return { messages };
};
