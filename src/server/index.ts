import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

const port = Number(process.env.PORT ?? 8787);
const http = createServer((_request, response) => { response.writeHead(200); response.end('The Darkest Age server\n'); });
const sockets = new WebSocketServer({ server: http, maxPayload: 4096 });
sockets.on('connection', socket => socket.on('message', () => { /* Room wiring is isolated behind this seam. */ }));
http.listen(port, () => console.log(`server listening on ${port}`));
