/**
 * Postgres as a Worker reaches it: every answer arrives `RTT_MS` late. Connecting is not slowed,
 * because Hyperdrive keeps connections ready. Its own process, so the app's work does not delay it.
 */
import net from 'node:net'

const [port, rtt] = [Number(process.env.PG_PORT), Number(process.env.RTT_MS)]
/** `ReadyForQuery`, idle: the end of the handshake. */
const READY = Buffer.from([0x5a, 0, 0, 0, 5, 0x49])

const server = net.createServer(client => {
  const upstream = net.connect(port, '127.0.0.1')
  client.setNoDelay(true)
  upstream.setNoDelay(true)
  let ready = false
  client.on('data', chunk => upstream.write(chunk))
  upstream.on('data', chunk => {
    if (ready) setTimeout(() => client.writable && client.write(chunk), rtt)
    else {
      client.write(chunk)
      ready = chunk.includes(READY)
    }
  })
  const end = () => {
    client.destroy()
    upstream.destroy()
  }
  for (const socket of [client, upstream]) {
    socket.on('error', end)
    socket.on('close', end)
  }
})
server.listen(0, '127.0.0.1', () => process.send?.({ port: server.address().port }))
