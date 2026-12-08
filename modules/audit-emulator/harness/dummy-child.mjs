// P09: processo fictício para testar supervisão, sem Firebase.
process.send({ type: 'ready', id: process.argv[2] });
process.on('message', msg => {
  if (msg && msg.type === 'die-unexpectedly') process.exit(17);
});
setTimeout(() => {}, 30000); // mantém o processo vivo até receber a ordem ou ser morto pelo supervisor
