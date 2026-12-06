// Rev17-Audit — filho fictício usado exclusivamente pelo autoteste de P09 (preflight.mjs). Não
// toca em Firebase, não representa um cliente real — só existe para exercitar a supervisão de
// processos (supervise.mjs) com um encerramento abrupto e controlado.
process.send({ type: 'ready', id: process.argv[2] });
process.on('message', msg => {
  if (msg && msg.type === 'die-unexpectedly') process.exit(17);
});
setTimeout(() => {}, 30000); // mantém o processo vivo até receber a ordem ou ser morto pelo supervisor
