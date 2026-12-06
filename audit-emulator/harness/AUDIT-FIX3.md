# Rev17-Audit-Fix3

Correções RA17-08 a RA17-14: entrega imediata e restauração do offset; diagnósticos planos (não e.data); critérios A3.1 e A3.2 reforçados; incremento zero preservado; reconexão independente da conclusão da publicação; erros IPC não aprovam; eventos novos de conectividade obrigatórios. B3 continua limitado à entrada antes da chamada SDK e pode ficar inconclusivo. Orçamento positivo é estimado pelo offset real restaurado, não medição exata de now no servidor. A3.2 verifica timeout aceito pelo servidor. Não houve execução integrada nesta sessão.

Atualização: extrair o ZIP completo em pasta temporária e copiar audit-emulator/harness/ sobre a instalação existente. Não substituir node_modules. Executar npm --prefix audit-emulator run audit:rev17.

Produção e regras intactas. RA17-07 e C/D pendentes.
