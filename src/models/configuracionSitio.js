import mongoose from 'mongoose';

// Configuracion general del frontend (un solo documento, clave 'sitio'): por ahora el logo
const ConfiguracionSitioSchema = new mongoose.Schema(
    {
        clave: { type: String, required: true, unique: true, default: 'sitio' },
        logo: {
            datos: Buffer,
            tipo: { type: String, enum: ['image/png', 'image/jpeg', 'image/webp'] },
            actualizado: Date,
        },
    },
    {
        collection: 'configuracionsitio',
        timestamps: { createdAt: 'fechaCreacion', updatedAt: 'fechaActualizacion' },
    }
);

export default mongoose.model('ConfiguracionSitio', ConfiguracionSitioSchema);
