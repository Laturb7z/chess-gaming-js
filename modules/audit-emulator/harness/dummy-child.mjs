// Processo fictício do P09 para testar o encerramento supervisionado, sem conexão ao Firebase.
process.send({ type: 'ready', id: process.argv[2] });
process.on('message', msg => {
  if (msg && msg.type === 'die-unexpectedly') process.exit(17);
});
setTimeout(() => {}, 30000); // mantém o processo vivo até receber a ordem ou ser morto pelo supervisor
