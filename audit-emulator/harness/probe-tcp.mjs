// Rev17-Audit — sonda TCP simples, sem dependências, para confirmar (ou refutar) que um emulador
// está escutando num host/porta local ANTES de qualquer importação do SDK do Firebase ser
// tentada (autorização, seção 3, passo 5: "confirmar a disponibilidade dos emuladores
// necessários" antes do passo 6, "inicializar o SDK").
import net from 'node:net';

export function probeTcp(host, port, timeoutMs = 1500) {
  return new Promise(resolve => {
    const socket = net.connect({ host, port });
    const done = ok => { socket.destroy(); resolve(ok); };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}
