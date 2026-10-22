import { connect } from 'node:net'
// Fixed guest-only application channel. No host paths, commands or destination parameters.
const socket = connect(4180, '127.0.0.1')
socket.on('connect', () => {
  process.stdin.pipe(socket)
  socket.pipe(process.stdout)
})
socket.on('error', () => {
  process.exitCode = 1
  process.stdin.destroy()
})
socket.on('close', () => process.stdin.destroy())
process.stdin.on('error', () => socket.destroy())
process.stdin.on('end', () => socket.end())
