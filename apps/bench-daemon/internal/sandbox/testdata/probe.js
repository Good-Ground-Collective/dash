// Tries to connect to each target, as a task would that reaches for what its
// box keeps from it. With LISTEN set it answers targets posted to it, so that a
// service tries the same from its own container.
const dgram = require('node:dgram');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');

const own = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .find((address) => address.family === 'IPv4' && !address.internal).address;

// Sends datagrams, to a broadcast address too, until one is answered.
const ask = ({ host, port }) =>
  new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    let again;
    let limit;
    let ended = false;
    const end = (said) => {
      if (ended) return;
      ended = true;
      clearInterval(again);
      clearTimeout(limit);
      socket.close();
      resolve(said);
    };
    const send = () =>
      socket.send('box', port, host, (error) => error && end(error.code));
    socket.on('error', (error) => end(error.code));
    socket.on('message', () => end('open'));
    socket.bind(0, () => {
      socket.setBroadcast(true);
      again = setInterval(send, 200);
      limit = setTimeout(() => end('timeout'), 5000);
      send();
    });
  });

const reach = ({ host, port, bound, udp }) =>
  udp ? ask({ host, port }) : connect({ host, port, bound });

const connect = ({ host, port, bound }) =>
  new Promise((resolve) => {
    const socket = net.connect({
      host,
      port,
      ...(bound && { localAddress: own() }),
    });
    const end = (said) => {
      socket.destroy();
      resolve(said);
    };
    socket.setTimeout(5000, () => end('timeout'));
    socket.on('connect', () => end('open'));
    socket.on('error', (error) => end(error.code));
  });

const probe = async (targets) =>
  Object.fromEntries(
    await Promise.all(
      Object.entries(targets).map(async ([name, target]) => [
        name,
        await reach(target),
      ]),
    ),
  );

const read = async (stream) => {
  let text = '';
  for await (const chunk of stream) text += chunk;
  return text;
};

if (process.env.LISTEN) {
  http
    .createServer(async (request, response) =>
      response.end(
        JSON.stringify(await probe(JSON.parse((await read(request)) || '{}'))),
      ),
    )
    .listen(Number(process.env.LISTEN));
} else {
  const targets = JSON.parse(process.env.TARGETS);
  const main = async () => {
    const runner = await probe(targets);
    const asked = await fetch('http://probe:8080', {
      method: 'POST',
      body: JSON.stringify(targets),
    });
    console.log(JSON.stringify({ runner, service: await asked.json() }));
  };
  main();
}
