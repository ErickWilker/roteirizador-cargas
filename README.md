# Roteirizador de Cargas — Montagem Inteligente de Cargas de Fardos

Sistema que monta a carga certa de primeira: lê o estoque e os pedidos (a planilha que o analista lia na mão), sugere a melhor composição para a rota e o veículo, e — ao confirmar — **dá baixa automática nos fardos usados**, acabando com a divergência de estoque. O sistema sugere e valida; **quem decide é o analista**.

## O problema (vivido na prática)

Na indústria de fraldas, a montagem de carga era manual:

1. O analista abria uma planilha com estoque, pedidos e itens — **dividida por estados**;
2. Tentava montar a carga de cabeça/na planilha, juntando os estados da rota;
3. Depois lançava tudo no ERP (Protheus);
4. **Nem sempre a carga fechava** — estourava o baú ou sobrava pedido, e o retrabalho começava.

E quando a baixa não batia com o que realmente foi carregado, nascia a **divergência de estoque**: o sistema dizia que tinha fardo que já tinha saído no caminhão.

## As regras de negócio (do processo real)

- **Divisão por estados (UF):** a planilha de pedidos vem dividida por estados. Cada pedido mostra sua **UF de destino** em destaque, e a lista de pedidos pode ser **filtrada por UF** (e por rota) na aba *Pedidos*.
- **Uma carga junta no máximo 3 estados:** na tela *Montar Carga*, o analista seleciona de **1 a 3 UFs** para compor a rota daquela carga. A **4ª UF é bloqueada** com aviso claro — *"uma carga pode juntar no máximo 3 estados"*. A sugestão e a seleção manual só enxergam pedidos das UFs escolhidas, e a carga registrada no histórico mostra os estados atendidos.
- **Dois tipos de carga:**
  - **Venda** — monta a partir dos pedidos de clientes das UFs selecionadas.
  - **Transferência** — entre unidades/CDs da própria empresa. **Não usa pedidos**: o analista informa a unidade/CD de destino (ex.: "CD Uberlândia") e seleciona itens e quantidades de fardos **direto do estoque**. Ao confirmar, a baixa no estoque acontece do mesmo jeito, e o histórico registra o tipo **Transferência** e o destino.
- **O analista decide (semi-automático):** a sugestão automática é só um botão — **"Sugerir composição"** — que **preenche uma seleção editável**. Nada é confirmado sem revisão: na etapa **"Revisão do analista"**, cada pedido aparece com empresa/cliente, cidade/UF, itens e quantidades, com **checkbox para incluir/excluir** da carga e **ajuste de fardos por pedido (+/−)**, recalculando a ocupação de m³ e peso em tempo real e bloqueando estouro de volume, peso ou estoque. Excluir um pedido retira os fardos dele da ocupação na hora.

## Por que o limite é o m³ (e não o peso)

Fralda é um produto **leve e volumoso**: um fardo ocupa muito espaço e pesa pouco. Os fardos são carregados à mão justamente para aproveitar cada canto do baú. Na prática, o baú **enche de volume muito antes de chegar perto do limite de peso** — por isso a ocupação é calculada em **m³ (cubagem)**, a partir das dimensões de cada fardo (comprimento × largura × altura).

O sistema respeita **os dois limites ao mesmo tempo**: volume (m³) e peso (kg). Se um dia a carga for de um produto pesado, o limite de peso também barra — ele mostra qual dos dois limitou e o que ficou de fora por isso.

## Como o sistema resolve

- **Estoque de fardos por SKU** — código, descrição, unidades por fardo, dimensões (com volume em m³ calculado automaticamente), peso e quantidade.
- **Pedidos divididos por estados**, agrupados por rota (cidade/UF), com prioridade Alta/Média/Baixa e filtro por UF.
- **Importação da planilha em CSV** — botões para baixar os modelos de estoque e de pedidos, preencher no Excel e importar. É a mesma planilha de antes, só que agora quem "lê" é o sistema.
- **Rota com 1 a 3 estados**, selecionados pelo analista — com bloqueio da 4ª UF.
- **Sugestão de composição** (algoritmo guloso por prioridade) restrita às UFs escolhidas: respeita estoque disponível, volume do baú e peso do veículo. Mostra:
  - ocupação do baú em % (m³) e peso em %;
  - a seleção pedido a pedido para a **revisão do analista**;
  - **o que ficou de fora e por quê** — sem estoque, sem espaço (m³), limite de peso, ou porque o analista não incluiu — e o que sobra de cada pedido para a próxima carga.
- **Transferências** direto do estoque para uma unidade/CD, com a mesma baixa automática.
- **Confirmar = baixa automática**: os fardos usados saem do estoque, os pedidos de venda são marcados como atendidos (total ou parcial), a carga vai para o histórico (com tipo, UFs atendidas ou destino da transferência) e a **planilha de estoque atualizada pode ser exportada em CSV**. Fim da divergência.
- **Capacidade definida pelo próprio usuário, na hora de montar a carga**: são 3 veículos — **Truck Baú** (padrão de referência: 45 m³ / 14.000 kg), **Carreta Baú** (100 m³ / 27.000 kg) e **Bitrem Baú** (195 m³ / 37.000 kg). Na tela *Montar Carga*, junto à escolha do veículo, há os campos **"Capacidade do baú (m³)"** e **"Capacidade de peso (kg)"**, pré-preenchidos com o padrão do veículo selecionado (ao trocar de veículo, os campos atualizam). É só digitar os valores reais do seu baú — ex.: sua carreta tem 92 m³ — e **toda a sugestão, as barras de ocupação, os bloqueios de estouro e os ajustes passam a usar os valores digitados**. Valores precisam ser maiores que zero; se forem inválidos, o sistema avisa e não monta a carga. Ao **confirmar** uma carga, os valores digitados viram o **novo padrão daquele veículo** (ficam salvos no navegador e aparecem também nas Configurações, onde os 3 veículos continuam editáveis). Quem já salvou seus próprios valores continua com eles — o padrão de fábrica (Bitrem 195 m³) só vale para quem nunca alterou.
- **Painel** com fardos em estoque, pedidos pendentes, cargas montadas e ocupação média.

## Como rodar

Sem servidor, sem instalação, sem chave de API: abra o arquivo `index.html` no navegador (computador ou celular). Funciona offline. Os dados ficam salvos no próprio navegador (localStorage) e já vêm com dados de demonstração realistas: 9 SKUs de fralda infantil/geriátrica e 14 pedidos em **3 estados** — MG (Uberlândia, Araxá, Patos de Minas), SP (Franca, Ribeirão Preto) e GO (Goiânia, Itumbiara). Para começar do zero, use **"Apagar dados de exemplo"** no Painel.

## Roteiro de demonstração

### Demonstração 1 — Venda multi-UF (a carga que antes não fechava)
1. Em *Montar Carga*, tipo **Venda**, marque os estados **MG e SP** (tente marcar uma 4ª UF num cliente com mais estados: o sistema bloqueia — máximo 3). Escolha a **Carreta Baú** (ou digite o m³ real do baú dele) e clique em **Sugerir composição**.
2. Mostre a barra de ocupação em m³ e a **Revisão do analista**: exclua um pedido na frente dele (os fardos saem da ocupação na hora), ajuste outro com +/−, e mostre a lista **"o que ficou de fora — e por quê"**.
3. Clique em **Confirmar carga e dar baixa no estoque**. Volte ao **Estoque**: os fardos saíram automaticamente. No **Histórico**, a carga aparece como **Venda**, com os estados **MG, SP** atendidos. Exporte a **planilha de estoque atualizada (CSV)** no Painel — o arquivo que antes era ajustado na mão, e errava.

### Demonstração 2 — Transferência entre CDs
1. Em *Montar Carga*, troque o tipo para **Transferência** e informe o destino, ex.: **CD Uberlândia**. Escolha o **Truck Baú**.
2. Na seleção do analista, monte a transferência com +/− direto do estoque (sem nenhum pedido na tela). Mostre as barras de ocupação respeitando o baú do truck.
3. Confirme: a baixa no estoque acontece do mesmo jeito, nenhum pedido é tocado, e o **Histórico** registra **Transferência → CD Uberlândia**.

## Funcionalidades

Cadastro/edição/exclusão de SKUs com volume calculado · pedidos divididos por UF com filtro por estado e por rota, prioridade e status (pendente/parcial/atendido) · importação e exportação CSV com modelos para baixar · rota de carga com 1 a 3 estados (4ª UF bloqueada) · sugestão gulosa de composição restrita às UFs selecionadas, respeitando estoque, m³ e kg · revisão do analista com incluir/excluir pedido e ajuste de fardos por pedido em tempo real · cargas de venda e de transferência (destino = unidade/CD, itens direto do estoque) · 3 veículos (Truck Baú, Carreta Baú e Bitrem Baú 195 m³) com capacidade de m³ e kg digitada pelo usuário na própria tela de montar a carga e salva como padrão do veículo ao confirmar · baixa automática de estoque na confirmação · histórico de cargas com tipo, UFs atendidas e destino · painel de indicadores · configurações de veículos editáveis · 100% offline, dados no navegador.

## Nota honesta

Esta é uma **demonstração standalone**: ela simula a planilha e o estoque localmente, sem integração com nenhum ERP. Num cliente real, o passo seguinte seria integrar com o ERP da empresa (ex.: TOTVS Protheus) — importando estoque/pedidos automaticamente e devolvendo a carga montada e a baixa já lançadas, eliminando a digitação manual nos dois sentidos.

## Testes

Lógica validada automaticamente em Node (`node --check` + suíte funcional de 38 asserções, todas passando):

- **Regressões:** cálculo de volume do fardo (70×45×40 cm = 0,126 m³), sugestão que nunca estoura o m³ (fardo de 1 m³ num baú de 100 m³ → exatamente 100 fardos), sugestão que nunca passa do estoque (estoque 40, pedido 60 → 40 fardos e 20 fora "sem estoque"), limite de peso (fardo de 1.000 kg → 27 fardos em 27.000 kg), prioridade (Alta integral antes da Baixa), baixa exata na confirmação (200→50 e 110→0, com pedido parcial/atendido corretos e bloqueio de baixa maior que o estoque) e capacidade digitada pelo usuário (validação rejeita m³/kg zerados, negativos ou vazios; capacidade digitada de 50 m³ limita a sugestão a exatamente 50 m³; valor digitado persiste como padrão do veículo).
- **Padrão do Bitrem:** o padrão de fábrica do Bitrem Baú é **195 m³ / 37.000 kg** — e uma configuração que o usuário já tenha salvo (ex.: 150 m³) **não** é sobrescrita pelo novo padrão.
- **Estados (UF):** seleção com 1 e com 3 UFs é válida; a **4ª UF é bloqueada** com o aviso "uma carga pode juntar no máximo 3 estados"; a sugestão com seleção [MG] só enxerga o pedido de MG (pedidos de outras UFs nem entram na conta), e com [MG, SP] atende os dois estados.
- **Transferência:** seleção de itens direto do estoque é validada (vazia ou acima do estoque é rejeitada), a confirmação baixa o estoque exatamente (200→120 e 110→80) e **nenhum pedido é tocado**.
- **Revisão do analista:** excluir manualmente um pedido da seleção retira todos os fardos dele da ocupação (50 fardos/60 m³ → 40 fardos/40 m³) e o item some dos itens da carga.
