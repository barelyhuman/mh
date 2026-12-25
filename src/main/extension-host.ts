// The process one extension's Node side runs in.
import { pathToFileURL } from 'node:url'
import { runHost } from './host'

runHost(process.parentPort, (file) => import(/* @vite-ignore */ pathToFileURL(file).href))
