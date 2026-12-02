import mongoose from 'mongoose'
import dotenv from 'dotenv'
import dns from 'dns'
import path from 'path'
import { fileURLToPath } from 'url'

dotenv.config()
if (!process.env.MONGODB_URI) {
  const __dbDir = path.dirname(fileURLToPath(import.meta.url))
  dotenv.config({ path: path.resolve(__dbDir, '../../.env') })
}

let isConnected = false

function maskMongoUri(uri = '') {
  return uri.replace(/\/\/([^:]+):([^@]+)@/, '//***:***@')
}

export async function connectDB() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/'
  const options = {
    dbName: 'developer_assistant',
    serverSelectionTimeoutMS: 10000,
  }

  try {
    mongoose.set('strictQuery', false)
    await mongoose.connect(uri, options)
    isConnected = true
    console.log('📦 MongoDB Connected:', maskMongoUri(uri), `(Database: ${mongoose.connection.name})`)
  } catch (err) {
    const isSrvDnsError =
      uri.startsWith('mongodb+srv://') &&
      /querySrv|EBADRESP|ESERVFAIL|ETIMEOUT|ENOTFOUND/i.test(err.message || '')

    if (isSrvDnsError) {
      try {
        console.warn(`📦 Local DNS failed SRV lookup (${err.message}). Retrying MongoDB Atlas with public DNS (8.8.8.8, 1.1.1.1)...`)
        dns.setServers(['8.8.8.8', '1.1.1.1'])
        await mongoose.connect(uri, options)
        isConnected = true
        console.log('📦 MongoDB Connected (via fallback DNS):', maskMongoUri(uri), `(Database: ${mongoose.connection.name})`)
        return
      } catch (retryErr) {
        isConnected = false
        console.warn(`📦 MongoDB Connection Notice: Could not connect to MongoDB (${retryErr.message}). Using unified persistence with graceful fallback.`)
        return
      }
    }

    isConnected = false
    console.warn(`📦 MongoDB Connection Notice: Could not connect to MongoDB (${err.message}). Using unified persistence with graceful fallback.`)
  }
}

export function isDBConnected() {
  return isConnected && mongoose.connection.readyState === 1
}

export default connectDB
