import express from 'express'
import morgan from 'morgan'
import {Server as Socketserver } from 'socket.io'
import http from 'http'
import cors from 'cors'
import bodyParser from 'body-parser'
import cookieParser from 'cookie-parser'
import conexion from './src/conexion/bd.js'
import sendgridRouter from './src/routes/sendgrid.js'
import auditoriaRouter from './src/routes/auditoria.js'
import configuracionRouter from './src/routes/configuracion.js'
import authRouter from './src/routes/auth.js'
import rutasRouter from './src/routes/rutas.js'
import catalogosRouter from './src/routes/catalogos.js'
import autenticar from './src/middlewares/autenticar.js'
//import router from './routes/apis.js'
//import login from './routes/auth.js'

import dot from 'dotenv'
//import db from './database/db.js'


const app = express()



//Creamos el servidor con el modulo http
const server = http.createServer(app)
const io = new Socketserver(server,{
    cors:{
        origin: '*'
    }
})

//conexion de middlewares
app.use(cors())
app.use(morgan('dev'))
app.use(bodyParser.urlencoded({ extended: false}))
app.use(bodyParser.json())
app.use(cookieParser())

//rutas
app.use('/api/auth', authRouter)
app.use('/api/rutas', rutasRouter)
app.use('/api/catalogos', autenticar, catalogosRouter)
// Logo publico (GET); cambiarlo o quitarlo exige sesion (ver el router)
app.use('/api/configuracion', configuracionRouter)
app.use('/api/sendgrid/auditoria', autenticar, auditoriaRouter)
app.use('/api/sendgrid', autenticar, sendgridRouter)



io.on('connection', (socket)=>{
    console.log(socket.id)
    console.log("Cliente conectado")


    socket.on('message',(message,nickname)=>{
        socket.broadcast.emit('message',{
            body: message,
            from: nickname
        })
    })
})

conexion(server)