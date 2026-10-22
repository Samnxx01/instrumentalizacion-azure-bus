import dotenv from "dotenv";
dotenv.config();

// Configuración de Wompi (usa tus llaves del panel)
export const INDIGO_CONFIG = {
  // Archivo de entrada con el que arranca el backend (ej. index.js)
  arranque: process.env.INICIALIZACION_DEL_BACKEND,
  UrlProduction: process.env.PUBLIC_BASE_URL,
  Colas: process.env.COLA,
  magicaSecret: process.env.PRIMARYKEY,
  Port: process.env.PORT,
  sendgridApiKey: process.env.SENDGRID_API_KEY,
  auth: {
    // Secreto para cifrar el JWT (JWE); minimo 32 caracteres
    jwtSecret: process.env.JWT_SECRET,
    // Vigencia del token, ej. '8h', '30m'
    jwtExpira: process.env.VIGENCIA,
  },
  mongo: {
    uri: process.env.MONGOURI,
    dbName: process.env.BDNAME,
    // Opcional. Servidores DNS para resolver mongodb+srv:// (separados por comas, ej. 8.8.8.8,1.1.1.1)
    dns: (process.env.MONGO_DNS || '')
      .split(',')
      .map((servidor) => servidor.trim())
      .filter(Boolean),
  },
  sqlServer: {
    server: process.env.SQL_SERVER,
    authType: process.env.SQL_AUTH_TYPE || 'azure-active-directory-default',
    clientId: process.env.AZURE_CLIENT_ID,
    clientSecret: process.env.AZURE_CLIENT_SECRET,
    tenantId: process.env.AZURE_TENANT_ID,
  },
  // Las bases a auditar y su fecha inicial se configuran en Mongo (coleccion basesauditoria)
  auditoria: {
    // Cada cuantos minutos se sincroniza automaticamente (0 = desactivado)
    sincronizarCadaMinutos: Number(process.env.AUDIT_SYNC_MINUTOS) || 0,
  },

};
