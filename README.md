# SENAI Automotivo 3D

Simulador educativo de oficina automotiva em JavaScript, HTML, CSS, Three.js e Vite. Funciona localmente, sem backend. Ambiente e veículos exibidos são procedurais e aproximados; medidas e procedimentos precisam de revisão docente.

## Executar

Requer Node.js 24, npm e navegador com WebGL 2. A publicação usa a mesma linha do Node.js.

```sh
npm ci
npm run dev
```

Abra a URL informada pelo Vite. Não abra o HTML diretamente pelo explorador. No PowerShell com bloqueio de `npm.ps1`, utilize `npm.cmd` em todos os comandos.

```sh
npm test
npm run lint
npm run format:check
npm run build
npm run preview
```

O build gera `dist/`, com entradas principal e `comparacao.html`. Sirva essa pasta por HTTP. `predev` e `prebuild` copiam decodificadores locais da versão instalada de Three.js.

ESLint verifica todo o código em src, testes, scripts e configurações. `format` e `format:check` aplicam Prettier aos módulos extraídos, testes e configuração: o estilo dos demais arquivos foi preservado para evitar mudanças apenas estéticas. ESLint e Prettier são dependências de desenvolvimento; nenhuma nova dependência de execução foi adicionada.

## Funcionalidades

**Troca manual de roda:** na janela de inspeção do carro didático, selecione a roda dianteira esquerda e escolha **Trocar roda — interação manual**. Solte os fixadores por gesto, retire a roda por arraste, alinhe/encaixe e fixe novamente nas peças 3D. Veja [passo a passo, arquivos e testes](docs/roda-manual.md).

**Pista externa e carro dirigível:** saia pelo portão ou nasça no pátio, aproxime-se do carro de testes e pressione **E** para dirigir. **W/S** aceleram/freiam e dão ré, **A/D** viram com resposta progressiva na saída e curvas mais abertas em alta velocidade, **ESPAÇO** é o freio de mão — com velocidade e esterço simultâneos o carro derrapa e deixa marcas de pneu no asfalto. A aceleração é progressiva, estilo Need for Speed (0 a 100 km/h em ~7,7 s), e a velocidade máxima é **150 km/h**. Batidas acima de 25 km/h amassam a carroceria e quebram uma peça (farol, lanterna ou retrovisor): os danos se acumulam, aparecem no HUD e, quando graves, limitam o carro a 55 km/h. Para reparar, pare, saia do carro (**E**) e pressione **E** novamente ou toque em **Interagir**. Na inspeção de reparos, gire o carro e clique em cada amassado para recuperar a chapa aos poucos. Para trocar um farol, trabalhe no conector e nos fixadores, retire o conjunto trincado, leve a peça nova da bandeja ao alojamento e acione a luz de teste. Cada etapa dá retorno imediato. Você pode alternar serviços e retomar a etapa em que parou enquanto a oficina estiver aberta. A **chave catraca (2)** serve para lanternas traseiras e retrovisores. O HUD mostra o que ainda falta para concluir o serviço. O pátio tem pista com zebras e curvas, área verde com árvores e arbustos, cerca e horizonte distante. Veja [arquitetura](docs/arquitetura.md#pátio-pista-e-recorte-por-área).

**Pneu furado na pista.** Um impacto acima de **70 km/h** na direção bloqueada pelo obstáculo fura um pneu e imobiliza o carro. Saia com **E** e pressione **E** ao lado do veículo para abrir a troca. Use o **Macaco** para erguer o carro, retire a roda, coloque o estepe, aperte os fixadores em cruz e baixe o carro com o macaco. Os reparos de carroceria continuam pendentes até serem concluídos.

**Recorte por área:** dentro da oficina o exterior não é desenhado e, fora dela, interior e equipamentos ficam ocultos; na faixa do portão as duas partes aparecem. A troca também ajusta luzes, neblina e alcance da câmera. O `shell` da oficina (paredes, portão, telhado) permanece visível dos dois lados. No pátio a neblina exponencial é densa (estilo Silent Hill): árvores e cerca surgem gradualmente do cinza e o horizonte desaparece; no interior ela fica leve para não atrapalhar as práticas.

**Inspeção e manutenção:** clique/toque no carro para abrir uma janela com o veículo centralizado e a oficina desfocada ao fundo. A janela lista as oito práticas do carro didático (roda manual, filtro, bateria, luzes, palheta, lavador, velas e pressão dos pneus); também é possível passear o mouse nas peças para ver nome/informação e clicar para abrir suas ações. A estação por proximidade e a tecla E não iniciam mais essas práticas. Gire/aproxime a câmera e use **Voltar à oficina** para retornar. O renderizador é reutilizado e o fundo fica pausado. Veja [ações, limitações, configuração e testes](docs/inspecao.md).

- Oficina procedural, laboratório, equipamentos, materiais locais, batching e instanciamento.
- Pátio externo com pista, área verde, cerca e carro dirigível com derrapagem e marcas de pneu.
- Recorte por área: interior e exterior alternam conforme a posição, reduzindo o custo de renderização.
- Caminhada WASD/setas, mouse, Shift, colisões, pausa e toque.
- Elevadores animados com veículos, colisão conforme altura e bloqueio de descida por ocupação.
- Bancada educativa, destaque de componentes, quiz, visita guiada e missão.
- Montagem de roda; filtro de ar; bateria e luzes; palheta do limpador; lavador; vela de ignição; calibragem dos pneus.
- Troca de óleo com coletor móvel, ferramentas, travas e perfis didáticos Corolla Hybrid, HB20 e Gol.
- Configurações gráficas, áudio opcional e progresso local sem cadastro.
- Página de comparação com seis câmeras, referências e exportação manual.

Entre em **Mexer no carro** (ou clique no carro didático) para abrir a janela e escolher roda, filtro, bateria, luzes, palheta, lavador, velas e pressão dos pneus. Para óleo, eleve um carro, aproxime-se do cárter e pressione E. Fora da oficina, use E no carro de testes para dirigir na pista. ESC pausa ou encerra a sessão conforme o estado. No celular, joystick à esquerda e arraste à direita para olhar; ao dirigir, o botão de freio de mão aparece na tela.

## VR, celular e Cardboard

Na tela inicial do celular, escolha **Modo celular · Olhar ao mover** para visão única ou **Modo VR · Tela dividida** para óculos que recebem o celular (Cardboard). Ambos usam os sensores de orientação. No PC, use **Entrar na Oficina**. WebXR continua disponível no código para testes.

Dentro de **Olhar ao mover**, toque em **VR**, no canto superior direito, para dividir a tela em duas imagens, uma para cada olho. Use o celular na horizontal dentro de óculos do tipo Cardboard. Os sensores continuam controlando a direção do olhar. Toque em **Voltar** para retornar à visão única sem sair da sessão; **◎** centraliza a visão e **×** encerra o modo celular. A opção de compartilhar com o PC fica disponível na visão única.

- **Celular:** exige HTTPS e sensores de orientação. A câmera acompanha o movimento do aparelho em **3DoF**, sem divisão estereoscópica. A posição do jogador permanece fixa quando não há teclado ou gamepad.
- **WebXR:** exige HTTPS (ou `localhost`), navegador compatível e headset/controle compatíveis. A referência é `local-floor`; a posição é 6DoF quando o dispositivo e o navegador a oferecem.
- **Cardboard:** exige HTTPS e sensores de orientação. A imagem é estereoscópica lado a lado, mas o rastreamento é somente de orientação (**3DoF**).
- **Visor VR:** duas câmeras paralelas usam IPD de 64 mm por padrão, projeções independentes e texturas separadas. Um compositor aplica o perfil óptico, correção radial configurável e bordas pretas, mantendo cada olho na metade correta. O FOV e o foco do desktop não são usados para calibrar o visor.
- **Alinhar lentes** abre na primeira entrada em VR sem perfil salvo e também fica na barra do visor. Com o celular deitado, ajuste a distância entre os anéis para coincidir com os centros das lentes. Pelo visor, o traço vertical esquerdo e o horizontal direito devem formar uma cruz dentro de um único anel. **Salvar alinhamento** aplica o ajuste à oficina. Em **Ajustar óculos VR** ou **⚙**, você também pode informar as medidas do celular e do visor. [Arquitetura e calibração](docs/mobile-vr.md)
- **Ordem dos olhos:** o padrão é olho esquerdo na metade esquerda e direito na metade direita. No modo VR, **⇄** inverte as duas imagens para ajustar a montagem do visor; toque novamente para restaurar. As duas câmeras usam a mesma pose em cada quadro. Ao fechar um olho, o olho que permanece aberto deve ver a sua imagem; se ele vê partes das duas metades, confira o alinhamento do celular e a divisória física dos óculos.
- **Controles:** mover o celular ou óculos orienta a câmera; **R** ou botão B do gamepad recentraliza; **E**, toque na tela ou gatilho do controle interage; **Esc** ou Start sai. Com teclado/gamepad, **WASD/setas** movem o jogador na direção da cabeça. No Cardboard, a caminhada é limitada a 1,5 m/s e não há corrida; fora dele, **Shift** continua correndo.
- **Celular:** o jogo solicita orientação horizontal e tela cheia, respeitando as áreas seguras. Não é necessário conectar o celular ao computador.
- **Painéis:** janelas de inspeção, bancada, óleo e reparos dependem do DOM e são abertas somente após sair do modo imersivo. A posição e o estado da oficina são preservados.

Para abrir pelo celular na mesma rede, gere o build e sirva a prévia no endereço LAN informado no terminal:

```sh
npm run build
npm run preview -- --host 0.0.0.0
```

Esse endereço HTTP serve para o modo tradicional. WebXR e sensores de orientação normalmente exigem **HTTPS**. Encaminhe a prévia por um proxy HTTPS ou túnel confiável e abra esse endereço no celular.

A implementação fica em `src/vr/`: `Compatibility` detecta suporte, `DeviceOrientationController` converte os sensores em pose, `StereoRenderer` desenha uma câmera por olho, `VRHUD` oferece recentralização e saída, `VRInput` reúne teclado/gamepad/toque e `VRManager` coordenada entrada, saída e restauração. `VRMovement` aplica locomoção relativa à cabeça com a colisão existente. O `Engine` mantém um único loop e o `Game` preserva o modo tradicional.

### Espelhar o jogo no PC

Abra o mesmo endereço do jogo nos dois aparelhos. No PC, clique em **Conectar ao celular**. No celular, entre no modo de movimento, toque em **↗** e digite o código de seis dígitos exibido no PC. O código vale por cinco minutos.

A digitação do código fica isolada dos comandos do jogo: números não equipam ferramentas e teclas de interação/movimento não são executadas enquanto o diálogo está aberto.

O vídeo e os comandos trafegam diretamente entre o celular e o PC por WebRTC. O endpoint `/__oficina_pairing` serve apenas para a sinalização inicial e está disponível em `npm run dev` e `npm run preview`. Aponte o túnel ou proxy HTTPS para um desses servidores. Uma hospedagem estática de `dist/` também precisa encaminhar esse endpoint.

Para testar, conecte os dois aparelhos à mesma rede local. Se o vídeo não abrir, clique em **Gerar novo código** no PC e reabra o compartilhamento no celular. Redes com isolamento entre dispositivos, firewalls restritivos ou certos tipos de NAT podem impedir a conexão direta.

### Testes de VR

```sh
npm test
npm run lint
npm run build
npm run test:browser        # regressão do modo tradicional
npm run test:browser:vr     # entrada real, sensores simulados, estereoscopia e retorno
```

Os smokes de navegador requerem o servidor de desenvolvimento ativo (`npm run dev -- --port 5175 --strictPort`) e Chromium com depuração remota na porta 9225, em um perfil de teste separado. Se for preciso alterar as URLs, inclua o caminho base da aplicação em `SMOKE_BASE_URL` (por padrão, `http://127.0.0.1:5175/Projeto-Automotivo2/`) e use `SMOKE_DEBUG_URL` para o endereço da depuração. O smoke de VR usa eventos de orientação simulados e valida o modo celular em tela inteira, a estereoscopia Cardboard, recentralização, posição fixa sem entrada externa, movimento por teclado e restauração da câmera. O relatório é gravado em `.browser-refactor/vr-results.json`.

A validação automatizada não substitui testes em headset e celular reais: suporte WebXR real, permissões iOS/Android, botão Cardboard, conforto óptico, latência dos sensores, FPS e gamepad físico precisam ser conferidos no hardware de destino.

O suporte opcional a GLB/Draco/KTX2 e três LOD existe em VehicleFleet. **Os modelos GLB não estão presentes nem habilitados no JSON atual.** Os perfis de óleo não transformam a carroceria em réplica do fabricante. Suspensão e escapamento têm representação visual; não há atividades independentes deles nem lavagem de chassi.

## Organização

```text
src/
  main.js          entrada mínima
  core/            Game, Engine, GameLoop, Controls, CollisionSystem, AreaZones
  graphics/        Renderer, StaticReflections
  machines/        LiftMotion e VehicleMotion (estado sem Three.js)
  world/           cenário, arquitetura, iluminação, materiais, lotes e pátio externo
  objects/         veículos procedurais, carro dirigível, elevadores, equipamentos e adaptadores
  vehicles/        VehicleData, VehicleFleet, materiais, LOD e sombras
  education/       regras de quiz, montagem, serviços e óleo
  systems/         sessões 3D, direção, interação, dados, progresso e áudio
  ui/              HUD, painéis, toque e estilos de atividades
  vr/              compatibilidade, sensores, estereoscopia, HUD, entrada e sessão VR
  utils/           descarte compartilhado de recursos
public/            data/ e referencias/
scripts/           auditoria, decodificadores e smoke gráfico
tests/             testes Node e fixture gráfica isolada
docs/              arquitetura, auditoria e guias das práticas
```

## Adicionar funcionalidades

**Carro de testes:** `workshop.json.driving` define `spawn` (x, z) e `heading` (radianos) do veículo no pátio. Pista, zebras, cerca e vegetação derivam das dimensões da oficina em `src/world/OutdoorArea.js`; gráficos veiculares ficam em `src/objects/DrivableCar.js` e a física em `src/machines/VehicleMotion.js`, testada sem navegador.

**Veículo visual:** cadastre em `src/vehicles/VehicleData.js`, disponibilize `public/models/vehicles/<id>/lod0.glb`, `lod1.glb` e `lod2.glb` e inclua uma entrada em `workshop.json.vehicles` com `model`, `position`, `rotation` e `distances` (exemplo `[0,12,28]`). Use metros, Y para cima, Z para frente e origem no piso. Frota visual não acrescenta automaticamente colisões ou manutenção. Para veículos procedurais do elevador, configure `reconstruction.lifts`; os perfis de óleo ficam em `OilChangeActivity`. Consulte [veículos](docs/veiculos-threejs.md).

**Máquina:** equipamentos com painel usam `equipment.json` e `activities.json`; `model` opcional substitui a aparência, mantendo a colisão configurada. Para comportamento próprio, implemente adaptador com `data.id`, `anchor` (Vector3), `outline`, `setHighlight` e `update`, use `registry.attach` e conecte a ação em Game. Mantenha o estado independente da interface, como LiftMotion. Cadastrar um nome não gera a máquina real.

**Atividade:** implemente regras testáveis em `education/`. Para serviço sequencial simples, acrescente uma definição em `ServiceActivity.jobs` e seus alvos/apresentação na sessão. Para prática diferente, crie uma sessão em `systems/` com `update` e `dispose`, coordenando regras, câmera e UI, e conecte-a em Game. As regras das outras atividades permanecem independentes. Consulte [montagem](docs/pratica-montagem.md) e [óleo](docs/troca-de-oleo.md).

## Verificação e restauração

### Publicação com pareamento de celular

O Blueprint acompanha `main` e solicita atualização em cada commit. Essas opções precisam estar sincronizadas no serviço do Render. O endpoint `/__oficina_status` informa se o processo de pareamento está ativo e qual commit o Render está executando. Ele também atende à verificação de saúde da hospedagem. O HTML é servido com revalidação de cache para carregar a versão atual após um deploy.

O comando `npm start` serve o build de `dist/` e o endpoint de pareamento no mesmo processo Node.js, usando a porta `PORT` da hospedagem (3000 localmente). Execute `npm ci --include=dev` e `npm run build` antes de iniciar. O jogo continua em `/Projeto-Automotivo2/`; a raiz redireciona para esse caminho.

Para conferir os arquivos compilados que a hospedagem está servindo, abra `/Projeto-Automotivo2/version.json`. O build gera esse arquivo com o commit informado pelo Render/GitHub, a data da compilação e os recursos incluídos. `phone-vr-entry` identifica a entrada **Modo VR · Tela dividida** na tela inicial. Esse arquivo também funciona em hospedagem estática; `/__oficina_status` depende de `npm start`.

Para publicar no Render, conecte este repositório por **New > Blueprint**, usando o arquivo `render.yaml`. Abra o endereço HTTPS gerado nos dois aparelhos. A configuração usa uma única instância gratuita; sessões de pareamento ficam em memória e expiram ao reiniciar o servidor. A instância gratuita pode suspender por inatividade. O vídeo continua usando WebRTC direto entre aparelhos e depende da conectividade da rede. O GitHub Pages continua servindo somente o jogo estático, sem o endpoint de pareamento.

### Pendências da publicação de teste

O Vite está fixado em 8.3.8 no manifesto e no lockfile. A instalação limpa e a auditoria de segurança (`npm audit`) ficaram bloqueadas pelo acesso ao registro npm. O lockfile foi atualizado com metadados públicos e ainda precisa ser confirmado por uma instalação limpa. A atualização de segurança não foi validada em execução neste ambiente.

Na validação anterior, os 179 testes automatizados, lint e formatação passaram. O build passou com o Vite 8.3.5 que já estava instalado. O build com 8.3.8, os smokes completos de navegador/VR (depuração Chromium indisponível) e os testes em celular/headset reais permanecem pendentes. As rotas corrigidas dos smokes foram verificadas por HTTP. Esta publicação de teste não representa validação completa do projeto.

Veja [relatório completo](docs/refatoracao.md) e [arquitetura](docs/arquitetura.md). Testes CPU e navegador headless não substituem conferência visual e medição no laboratório.

O smoke opcional `npm run test:browser` requer Vite na porta 5175 e Chromium com depuração na porta 9225, em perfil de teste separado. Ajuste URLs com `SMOKE_BASE_URL` e `SMOKE_DEBUG_URL`. Relatório e captura ficam em `.browser-refactor/`; a fixture não integra o build de produção.

O backup anterior à refatoração, incluindo alterações locais, está registrado no relatório. Não use reset destrutivo para restaurar: já havia trabalho não commitado. Documentos históricos de reconstrução permanecem em docs como registros da época.
