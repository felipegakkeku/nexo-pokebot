# Como contribuir

Bugs, ideias e código são bem-vindos. *(English issues and pull requests are welcome too.)*

## Relatar um bug ou sugerir algo

Abra uma [issue](https://github.com/felipegakkeku/nexo-pokebot/issues/new/choose) e escolha o modelo. **Nunca publique tokens, cookies, sessões ou arquivos `.pokebot-*`**: eles dão acesso à sua conta. Falha de segurança segue o caminho do [SECURITY.md](SECURITY.md).

## Enviar código

Pré-requisito: Windows com Node.js 24 LTS.

```powershell
npm.cmd ci
npm.cmd run hub      # abre o Hub
npm.cmd run check    # lint, build e testes: precisa passar antes do pull request
npm.cmd run testar-abertura   # abre cópias isoladas do app e confere se chegam ao Hub
```

Para mudanças grandes, combine antes em uma issue. O que se espera de um pull request:

- **Um assunto por vez**, com teste para o comportamento novo ou corrigido.
- **Leve**: baixo uso de CPU e RAM é o diferencial do projeto. Evite timers, animações contínuas e dependências novas.
- **Dentro das regras do PokeIdle**: até 4 contas, sem burlar limites nem sobrecarregar o servidor.
- **Textos em português, com a tradução em `src/electron/i18n.js`**.
- Se mexer em `src/`, rode `npm.cmd run build` e inclua o `dist/pokebot.user.js` gerado: o CI confere.
- Uma linha em `Unreleased` no [CHANGELOG.md](CHANGELOG.md).

Ao contribuir, você concorda em licenciar seu código sob a [AGPL-3.0](LICENSE). O crédito do seu trabalho fica no histórico do Git e no [NOTICE](NOTICE).

## Fazer um fork

Pode, a licença permite. Mantenha os créditos, publique o código-fonte sob AGPL-3.0 e use nome e ícone próprios. Os detalhes estão no [NOTICE](NOTICE).
