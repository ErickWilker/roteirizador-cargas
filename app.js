'use strict';
/* Roteirizador de Cargas — lógica pura (testável em Node) + interface do navegador.
   Produto leve e volumoso (fardos de fralda): o limite prático é o VOLUME (m³),
   mas o sistema respeita volume E peso. */

/* ============ LÓGICA PURA ============ */

function volumeFardoM3(compCm, largCm, altCm) {
  return (Number(compCm) * Number(largCm) * Number(altCm)) / 1000000;
}

function volumeItem(item) {
  return volumeFardoM3(item.comp, item.larg, item.alt);
}

var ORDEM_PRIORIDADE = { 'Alta': 0, 'Média': 1, 'Media': 1, 'Baixa': 2 };

function rotaDe(pedido) { return pedido.cidade + '/' + pedido.uf; }

/* ===== Regras de negócio CCM: estados (UF), rota e tipos de carga ===== */

/** Uma roteirização/carga pode juntar NO MÁXIMO 3 estados. */
var MAX_ESTADOS_ROTA = 3;

function ufDe(pedido) { return String(pedido.uf || '').toUpperCase(); }

/** UFs distintas presentes nos pedidos (ordenadas). */
function ufsDosPedidos(pedidos) {
  var s = {};
  pedidos.forEach(function (p) { if (ufDe(p)) s[ufDe(p)] = true; });
  return Object.keys(s).sort();
}

/** Normaliza uma seleção de UFs: maiúsculas, sem duplicar, sem vazios. */
function normalizarUfs(ufs) {
  var out = [], vistos = {};
  (ufs || []).forEach(function (u) {
    var uf = String(u || '').toUpperCase().trim();
    if (uf && !vistos[uf]) { vistos[uf] = true; out.push(uf); }
  });
  return out;
}

/**
 * Valida a seleção de estados de uma rota: de 1 até MAX_ESTADOS_ROTA UFs.
 * A 4ª UF é BLOQUEADA — uma carga pode juntar no máximo 3 estados.
 */
function validarSelecaoUfs(ufs) {
  var lista = normalizarUfs(ufs);
  if (!lista.length) return { ok: false, erro: 'Selecione pelo menos 1 estado (UF) para compor a rota da carga.' };
  if (lista.length > MAX_ESTADOS_ROTA) {
    return { ok: false, erro: 'Uma carga pode juntar no máximo ' + MAX_ESTADOS_ROTA + ' estados. Você selecionou ' + lista.length + ' (' + lista.join(', ') + ').' };
  }
  return { ok: true, ufs: lista };
}

/** Pedidos pendentes cuja UF está na seleção da rota. */
function pedidosDaSelecao(pedidos, ufs) {
  var sel = normalizarUfs(ufs);
  return pedidos.filter(function (p) { return sel.indexOf(ufDe(p)) >= 0 && pedidoRestante(p) > 0; });
}

/** Agrega alocações [{pedidoId, codigo, qtd}] em itens {codigo: qtd}. */
function itensDaSelecao(allocations) {
  var itens = {};
  (allocations || []).forEach(function (a) { if (a.qtd > 0) itens[a.codigo] = (itens[a.codigo] || 0) + a.qtd; });
  return itens;
}

/**
 * Valida uma seleção de TRANSFERÊNCIA (itens escolhidos direto do estoque,
 * sem nenhum pedido): quantidades positivas e dentro do estoque.
 * Retorna { ok, erro? }.
 */
function validarSelecaoTransferencia(itens, estoque) {
  var porCodigo = {};
  estoque.forEach(function (it) { porCodigo[it.codigo] = it; });
  var cods = Object.keys(itens || {}).filter(function (c) { return itens[c] > 0; });
  if (!cods.length) return { ok: false, erro: 'Selecione pelo menos 1 fardo do estoque para a transferência.' };
  for (var i = 0; i < cods.length; i++) {
    var it = porCodigo[cods[i]];
    if (!it) return { ok: false, erro: 'Item ' + cods[i] + ' não cadastrado no estoque.' };
    if (itens[cods[i]] > it.qtd) return { ok: false, erro: 'Estoque insuficiente para ' + cods[i] + ': há ' + it.qtd + ' fardos.' };
  }
  return { ok: true };
}

function pedidoRestante(p) { return Math.max(0, p.qtdFardos - (p.qtdAtendida || 0)); }

/** Capacidades padrão de referência (EDITÁVEIS pelo usuário). */
function configPadrao() {
  return {
    carreta: { nome: 'Carreta Baú', volMax: 100, pesoMax: 27000 },
    bitrem: { nome: 'Bitrem Baú', volMax: 195, pesoMax: 37000 },
    truck: { nome: 'Truck Baú', volMax: 45, pesoMax: 14000 }
  };
}

/** Mescla uma config salva com os padrões: garante os 3 veículos (ex.: config antiga sem Truck). */
function normalizarConfig(cfg) {
  var base = configPadrao();
  var out = {};
  Object.keys(base).forEach(function (chave) {
    var salvo = (cfg && cfg[chave]) || {};
    out[chave] = {
      nome: salvo.nome || base[chave].nome,
      volMax: Number(salvo.volMax) > 0 ? Number(salvo.volMax) : base[chave].volMax,
      pesoMax: Number(salvo.pesoMax) > 0 ? Number(salvo.pesoMax) : base[chave].pesoMax
    };
  });
  return out;
}

/** Valida a capacidade digitada na tela de montar carga: m³ e kg devem ser maiores que zero. */
function validarCapacidade(volMax, pesoMax) {
  var vol = Number(volMax), peso = Number(pesoMax);
  if (!isFinite(vol) || vol <= 0) return { ok: false, erro: 'Informe a capacidade do baú em m³ maior que zero.' };
  if (!isFinite(peso) || peso <= 0) return { ok: false, erro: 'Informe a capacidade de peso em kg maior que zero.' };
  return { ok: true, volMax: vol, pesoMax: peso };
}

/** Veículo efetivo da montagem: usa a capacidade DIGITADA na tela, não o padrão salvo. */
function veiculoComCapacidade(veiculoBase, volMax, pesoMax) {
  return Object.assign({}, veiculoBase, { volMax: Number(volMax), pesoMax: Number(pesoMax) });
}

/** Salva a capacidade digitada como novo padrão do veículo (devolve NOVA config). */
function aplicarCapacidadePadrao(config, chave, volMax, pesoMax) {
  var copia = JSON.parse(JSON.stringify(config));
  if (!copia[chave]) return normalizarConfig(copia);
  copia[chave].volMax = Number(volMax);
  copia[chave].pesoMax = Number(pesoMax);
  return copia;
}

/**
 * Sugestão gulosa de carga — é só uma SUGESTÃO: preenche a seleção que o
 * analista depois revisa, inclui/exclui e ajusta (a palavra final é dele).
 * pedidos: todos; ufsOuRota: array de UFs da rota (1 a 3 estados) ou, por
 * compatibilidade, uma rota "Cidade/UF" (usa a UF dela); veiculo: {nome, volMax, pesoMax}.
 * Só enxerga pedidos pendentes das UFs selecionadas.
 * Retorna { allocations:[{pedidoId, codigo, qtd}], itens: {codigo:qtd}, totalFardos,
 *           volUsado, pesoUsado, fora:[{pedidoId, numero, codigo, qtdFora, motivo}] }
 * Nunca sugere mais do que o estoque, nunca estoura volume nem peso.
 */
function sugerirCarga(pedidos, estoque, ufsOuRota, veiculo) {
  var ufs;
  if (Array.isArray(ufsOuRota)) ufs = normalizarUfs(ufsOuRota);
  else { var partes = String(ufsOuRota || '').split('/'); ufs = normalizarUfs([partes[partes.length - 1]]); }
  var porCodigo = {};
  estoque.forEach(function (it) { porCodigo[it.codigo] = it; });
  var disponivel = {};
  estoque.forEach(function (it) { disponivel[it.codigo] = it.qtd; });

  var daRota = pedidosDaSelecao(pedidos, ufs);
  daRota.sort(function (a, b) {
    var pa = ORDEM_PRIORIDADE[a.prioridade] != null ? ORDEM_PRIORIDADE[a.prioridade] : 1;
    var pb = ORDEM_PRIORIDADE[b.prioridade] != null ? ORDEM_PRIORIDADE[b.prioridade] : 1;
    if (pa !== pb) return pa - pb;
    return String(a.numero).localeCompare(String(b.numero), 'pt-BR', { numeric: true });
  });

  var allocations = [];
  var itens = {};
  var fora = [];
  var volUsado = 0, pesoUsado = 0, totalFardos = 0;
  var EPS = 1e-9;

  daRota.forEach(function (p) {
    var item = porCodigo[p.codigo];
    var quer = pedidoRestante(p);
    if (!item) {
      fora.push({ pedidoId: p.id, numero: p.numero, codigo: p.codigo, qtdFora: quer, motivo: 'item não cadastrado no estoque' });
      return;
    }
    var volF = volumeItem(item);
    var porEstoque = disponivel[p.codigo] || 0;
    var porVolume = volF > 0 ? Math.floor((veiculo.volMax - volUsado + EPS) / volF) : quer;
    var porPeso = item.peso > 0 ? Math.floor((veiculo.pesoMax - pesoUsado + EPS) / item.peso) : quer;
    var entra = Math.min(quer, porEstoque, porVolume, porPeso);
    if (entra < 0) entra = 0;
    if (entra > 0) {
      allocations.push({ pedidoId: p.id, codigo: p.codigo, qtd: entra });
      itens[p.codigo] = (itens[p.codigo] || 0) + entra;
      disponivel[p.codigo] -= entra;
      volUsado += entra * volF;
      pesoUsado += entra * item.peso;
      totalFardos += entra;
    }
    if (entra < quer) {
      var motivo;
      if (porEstoque <= entra && porEstoque < quer) motivo = 'sem estoque suficiente';
      else if (porVolume <= porPeso) motivo = 'sem espaço no baú (limite de volume/m³)';
      else motivo = 'limite de peso do veículo';
      fora.push({ pedidoId: p.id, numero: p.numero, codigo: p.codigo, qtdFora: quer - entra, motivo: motivo });
    }
  });

  return { allocations: allocations, itens: itens, totalFardos: totalFardos, volUsado: volUsado, pesoUsado: pesoUsado, fora: fora };
}

/** Totais de uma carga a partir de itens agregados {codigo: qtd}. */
function totaisCarga(itens, estoque) {
  var porCodigo = {};
  estoque.forEach(function (it) { porCodigo[it.codigo] = it; });
  var vol = 0, peso = 0, fardos = 0;
  Object.keys(itens).forEach(function (cod) {
    var it = porCodigo[cod]; if (!it) return;
    vol += itens[cod] * volumeItem(it);
    peso += itens[cod] * it.peso;
    fardos += itens[cod];
  });
  return { vol: vol, peso: peso, fardos: fardos };
}

/** Baixa de estoque: devolve NOVO array de estoque descontado. Lança erro se faltar estoque. */
function aplicarBaixaEstoque(estoque, itens) {
  var copia = estoque.map(function (it) { return Object.assign({}, it); });
  var porCodigo = {};
  copia.forEach(function (it) { porCodigo[it.codigo] = it; });
  Object.keys(itens).forEach(function (cod) {
    if (!porCodigo[cod] || porCodigo[cod].qtd < itens[cod]) {
      throw new Error('Estoque insuficiente para ' + cod);
    }
  });
  Object.keys(itens).forEach(function (cod) { porCodigo[cod].qtd -= itens[cod]; });
  return copia;
}

/** Aplica as alocações aos pedidos: devolve NOVO array com qtdAtendida/status atualizados. */
function aplicarAtendimentoPedidos(pedidos, allocations) {
  var copia = pedidos.map(function (p) { return Object.assign({}, p); });
  var porId = {};
  copia.forEach(function (p) { porId[p.id] = p; });
  allocations.forEach(function (a) {
    var p = porId[a.pedidoId]; if (!p) return;
    p.qtdAtendida = (p.qtdAtendida || 0) + a.qtd;
    p.status = p.qtdAtendida >= p.qtdFardos ? 'atendido' : 'parcial';
  });
  return copia;
}

function csvEscape(v) {
  var s = String(v == null ? '' : v);
  return (s.indexOf(';') >= 0 || s.indexOf('"') >= 0 || s.indexOf('\n') >= 0) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function gerarCSVEstoque(estoque) {
  var linhas = ['codigo;descricao;unidades_por_fardo;comprimento_cm;largura_cm;altura_cm;peso_kg;quantidade_fardos;volume_m3_por_fardo'];
  estoque.forEach(function (it) {
    linhas.push([it.codigo, it.descricao, it.unPorFardo, it.comp, it.larg, it.alt, it.peso, it.qtd, volumeItem(it).toFixed(4)].map(csvEscape).join(';'));
  });
  return linhas.join('\n');
}

function modeloCSVEstoque() {
  return 'codigo;descricao;unidades_por_fardo;comprimento_cm;largura_cm;altura_cm;peso_kg;quantidade_fardos\n' +
    'FRD-INF-M;Fralda Infantil M — fardo;80;70;45;40;8;200\n' +
    'FRD-GER-G;Fralda Geriátrica G — fardo;30;80;55;45;12;110';
}

function modeloCSVpedidos() {
  return 'numero;cliente;cidade;uf;codigo_item;quantidade_fardos;prioridade\n' +
    '2001;Distribuidora Exemplo;Uberlândia;MG;FRD-INF-M;150;Alta\n' +
    '2002;Mercado Exemplo;Araxá;MG;FRD-GER-G;60;Média';
}

/** Parser CSV simples: aceita ; ou , como separador (detecta pelo cabeçalho). */
function parseCSV(texto) {
  var linhas = String(texto).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(function (l) { return l.trim() !== ''; });
  if (linhas.length < 2) return [];
  var sep = linhas[0].indexOf(';') >= 0 ? ';' : ',';
  function splitLinha(linha) {
    var out = [], atual = '', aspas = false;
    for (var i = 0; i < linha.length; i++) {
      var c = linha[i];
      if (aspas) {
        if (c === '"') { if (linha[i + 1] === '"') { atual += '"'; i++; } else aspas = false; }
        else atual += c;
      } else if (c === '"') aspas = true;
      else if (c === sep) { out.push(atual.trim()); atual = ''; }
      else atual += c;
    }
    out.push(atual.trim());
    return out;
  }
  var cab = splitLinha(linhas[0]).map(function (h) { return h.toLowerCase(); });
  var registros = [];
  for (var i = 1; i < linhas.length; i++) {
    var cols = splitLinha(linhas[i]);
    var obj = {};
    cab.forEach(function (h, idx) { obj[h] = cols[idx]; });
    registros.push(obj);
  }
  return registros;
}

function numBR(v) { var n = parseFloat(String(v == null ? '' : v).replace(/\./g, '').replace(',', '.')); return isNaN(n) ? parseFloat(v) || 0 : n; }

/* Exporta a lógica pura para testes em Node. */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    volumeFardoM3: volumeFardoM3, volumeItem: volumeItem, rotaDe: rotaDe, pedidoRestante: pedidoRestante,
    sugerirCarga: sugerirCarga, totaisCarga: totaisCarga, aplicarBaixaEstoque: aplicarBaixaEstoque,
    aplicarAtendimentoPedidos: aplicarAtendimentoPedidos, gerarCSVEstoque: gerarCSVEstoque,
    modeloCSVEstoque: modeloCSVEstoque, modeloCSVpedidos: modeloCSVpedidos, parseCSV: parseCSV,
    configPadrao: configPadrao, normalizarConfig: normalizarConfig, validarCapacidade: validarCapacidade,
    veiculoComCapacidade: veiculoComCapacidade, aplicarCapacidadePadrao: aplicarCapacidadePadrao,
    MAX_ESTADOS_ROTA: MAX_ESTADOS_ROTA, ufDe: ufDe, ufsDosPedidos: ufsDosPedidos, normalizarUfs: normalizarUfs,
    validarSelecaoUfs: validarSelecaoUfs, pedidosDaSelecao: pedidosDaSelecao, itensDaSelecao: itensDaSelecao,
    validarSelecaoTransferencia: validarSelecaoTransferencia
  };
}

/* ============ INTERFACE (só no navegador) ============ */
if (typeof document !== 'undefined') {
  var LS = { estoque: 'rc_estoque', pedidos: 'rc_pedidos', cargas: 'rc_cargas', config: 'rc_config' };
  var seq = 0;
  function novoId() { return 'id' + Date.now() + '_' + (++seq); }
  function fmt(n, casas) { return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: casas || 0, maximumFractionDigits: casas || 0 }); }
  function fmtR(n) { return 'R$ ' + fmt(n, 2); }

  var DEMO_ESTOQUE = [
    { codigo: 'FRD-INF-P', descricao: 'Fralda Infantil P — fardo', unPorFardo: 96, comp: 70, larg: 45, alt: 35, peso: 7.5, qtd: 120 },
    { codigo: 'FRD-INF-M', descricao: 'Fralda Infantil M — fardo', unPorFardo: 80, comp: 70, larg: 45, alt: 40, peso: 8, qtd: 200 },
    { codigo: 'FRD-INF-G', descricao: 'Fralda Infantil G — fardo', unPorFardo: 72, comp: 75, larg: 45, alt: 40, peso: 8.5, qtd: 180 },
    { codigo: 'FRD-INF-XG', descricao: 'Fralda Infantil XG — fardo', unPorFardo: 64, comp: 75, larg: 50, alt: 40, peso: 9, qtd: 90 },
    { codigo: 'FRD-INF-XXG', descricao: 'Fralda Infantil XXG — fardo', unPorFardo: 56, comp: 80, larg: 50, alt: 40, peso: 9.5, qtd: 40 },
    { codigo: 'FRD-GER-M', descricao: 'Fralda Geriátrica M — fardo', unPorFardo: 30, comp: 80, larg: 50, alt: 45, peso: 11, qtd: 140 },
    { codigo: 'FRD-GER-G', descricao: 'Fralda Geriátrica G — fardo', unPorFardo: 30, comp: 80, larg: 55, alt: 45, peso: 12, qtd: 110 },
    { codigo: 'ABS-GER', descricao: 'Absorvente Geriátrico — fardo', unPorFardo: 40, comp: 70, larg: 40, alt: 30, peso: 6, qtd: 75 },
    { codigo: 'LEN-UMD', descricao: 'Lenço Umedecido — caixa/fardo', unPorFardo: 60, comp: 50, larg: 40, alt: 30, peso: 9, qtd: 300 }
  ];
  function demoPedidos(estoque) {
    var cod = {}; estoque.forEach(function (i) { cod[i.codigo] = i.id; });
    function p(numero, cliente, cidade, uf, codigo, qtd, prioridade) {
      return { id: novoId(), numero: numero, cliente: cliente, cidade: cidade, uf: uf, codigo: codigo, skuId: cod[codigo], qtdFardos: qtd, qtdAtendida: 0, prioridade: prioridade, status: 'pendente', exemplo: true };
    }
    return [
      p('1001', 'Distribuidora Triângulo', 'Uberlândia', 'MG', 'FRD-INF-M', 300, 'Alta'),
      p('1002', 'Supermercado Boa Praça', 'Uberlândia', 'MG', 'FRD-INF-G', 250, 'Alta'),
      p('1003', 'Farmácia Saúde Total', 'Uberlândia', 'MG', 'FRD-GER-M', 150, 'Média'),
      p('1011', 'Mercado Central', 'Uberlândia', 'MG', 'FRD-INF-XXG', 60, 'Baixa'),
      p('1004', 'Distribuidora Araxá', 'Araxá', 'MG', 'FRD-INF-P', 120, 'Alta'),
      p('1005', 'Drogaria Araxá', 'Araxá', 'MG', 'LEN-UMD', 100, 'Média'),
      p('1006', 'Atacado Patos', 'Patos de Minas', 'MG', 'FRD-INF-XG', 80, 'Alta'),
      p('1007', 'Casa de Repouso Vida Nova', 'Patos de Minas', 'MG', 'FRD-GER-G', 90, 'Média'),
      p('1008', 'Distribuidora Franca', 'Franca', 'SP', 'FRD-INF-M', 180, 'Alta'),
      p('1009', 'Atacado Ribeirão', 'Ribeirão Preto', 'SP', 'FRD-GER-M', 200, 'Alta'),
      p('1010', 'Supermercado Ribeirão', 'Ribeirão Preto', 'SP', 'FRD-INF-G', 150, 'Baixa'),
      p('1012', 'Distribuidora Goiânia', 'Goiânia', 'GO', 'FRD-INF-G', 170, 'Alta'),
      p('1013', 'Farmácia Goiânia', 'Goiânia', 'GO', 'FRD-GER-G', 70, 'Média'),
      p('1014', 'Atacado Itumbiara', 'Itumbiara', 'GO', 'FRD-INF-P', 90, 'Baixa')
    ];
  }

  var state = { estoque: [], pedidos: [], cargas: [], config: configPadrao(), draft: null, ufsSel: [], tipoCarga: 'venda' };

  function salvar() {
    localStorage.setItem(LS.estoque, JSON.stringify(state.estoque));
    localStorage.setItem(LS.pedidos, JSON.stringify(state.pedidos));
    localStorage.setItem(LS.cargas, JSON.stringify(state.cargas));
    localStorage.setItem(LS.config, JSON.stringify(state.config));
  }
  function carregar() {
    try {
      var e = localStorage.getItem(LS.estoque), p = localStorage.getItem(LS.pedidos), c = localStorage.getItem(LS.cargas), cfg = localStorage.getItem(LS.config);
      if (cfg) state.config = normalizarConfig(JSON.parse(cfg));
      if (e) { state.estoque = JSON.parse(e); state.pedidos = p ? JSON.parse(p) : []; state.cargas = c ? JSON.parse(c) : []; return; }
    } catch (err) { /* dados corrompidos: volta à demonstração */ }
    state.estoque = DEMO_ESTOQUE.map(function (d) { return Object.assign({ id: novoId(), exemplo: true }, d); });
    state.pedidos = demoPedidos(state.estoque);
    state.cargas = [];
    salvar();
  }

  function veiculoAtual() {
    var chave = document.getElementById('carga-veiculo').value;
    return state.config[chave];
  }
  /** Veículo efetivo de um rascunho de carga: usa a capacidade DIGITADA na tela de montar carga. */
  function veiculoDoDraft(draft) {
    var base = state.config[draft.veiculoChave] || {};
    return { nome: draft.veiculoNome || base.nome || '', volMax: draft.volMax, pesoMax: draft.pesoMax };
  }
  /** Pré-preenche os campos de capacidade da tela Montar Carga com o padrão do veículo selecionado. */
  function preencherCamposCapacidade() {
    var veic = veiculoAtual(); if (!veic) return;
    document.getElementById('carga-vol').value = veic.volMax;
    document.getElementById('carga-peso').value = veic.pesoMax;
    document.getElementById('carga-cap-msg').textContent = '';
  }
  /** Lê e valida os campos de capacidade digitados. Retorna {volMax, pesoMax} ou null (com aviso na tela). */
  function lerCapacidadeDigitada() {
    var res = validarCapacidade(document.getElementById('carga-vol').value, document.getElementById('carga-peso').value);
    var msg = document.getElementById('carga-cap-msg');
    if (!res.ok) { msg.textContent = '⚠ ' + res.erro + ' A carga não foi montada.'; return null; }
    msg.textContent = '';
    return res;
  }
  function itemPorCodigo(cod) { return state.estoque.find(function (i) { return i.codigo === cod; }); }

  /* ---- Render ---- */
  function renderPainel() {
    var fardos = state.estoque.reduce(function (s, i) { return s + i.qtd; }, 0);
    var pendentes = state.pedidos.filter(function (p) { return pedidoRestante(p) > 0; }).length;
    document.getElementById('kpi-fardos').textContent = fmt(fardos);
    document.getElementById('kpi-pedidos').textContent = fmt(pendentes);
    document.getElementById('kpi-cargas').textContent = fmt(state.cargas.length);
    var media = state.cargas.length ? state.cargas.reduce(function (s, c) { return s + c.ocupacaoVol; }, 0) / state.cargas.length : 0;
    document.getElementById('kpi-ocupacao').textContent = fmt(media, 1) + '%';
  }

  function renderEstoque() {
    var tb = document.getElementById('tbody-estoque');
    tb.innerHTML = '';
    state.estoque.forEach(function (it) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td>' + it.codigo + '</td><td>' + it.descricao + '</td><td>' + it.unPorFardo + '</td>' +
        '<td>' + it.comp + '×' + it.larg + '×' + it.alt + '</td><td>' + fmt(volumeItem(it), 4) + ' m³</td>' +
        '<td>' + fmt(it.peso, 2) + ' kg</td><td><strong>' + it.qtd + '</strong></td>' +
        '<td><button class="btn mini secundario" data-editar="' + it.id + '">Editar</button> <button class="btn mini perigo" data-excluir="' + it.id + '">Excluir</button></td>';
      tb.appendChild(tr);
    });
    var sel = document.getElementById('ped-sku');
    sel.innerHTML = state.estoque.map(function (i) { return '<option value="' + i.id + '">' + i.codigo + ' — ' + i.descricao + '</option>'; }).join('');
  }

  function rotas() {
    var s = {}; state.pedidos.forEach(function (p) { s[rotaDe(p)] = true; });
    return Object.keys(s).sort();
  }

  function renderPedidos() {
    var filtro = document.getElementById('filtro-rota');
    var atual = filtro.value;
    filtro.innerHTML = '<option value="">Todas as rotas</option>' + rotas().map(function (r) { return '<option>' + r + '</option>'; }).join('');
    filtro.value = atual;
    // Filtro por UF: a planilha vem dividida por estados.
    var filtroUf = document.getElementById('filtro-uf');
    var ufAtual = filtroUf.value;
    var ufs = ufsDosPedidos(state.pedidos);
    filtroUf.innerHTML = '<option value="">Todos os estados (UF)</option>' + ufs.map(function (u) {
      var n = state.pedidos.filter(function (p) { return ufDe(p) === u && pedidoRestante(p) > 0; }).length;
      return '<option value="' + u + '">' + u + ' (' + n + ' pendentes)</option>';
    }).join('');
    filtroUf.value = ufAtual;
    var cont = document.getElementById('lista-pedidos');
    cont.innerHTML = '';
    rotas().forEach(function (rota) {
      if (atual && rota !== atual) return;
      var lista = state.pedidos.filter(function (p) { return rotaDe(p) === rota; });
      if (ufAtual && ufDe(lista[0]) !== ufAtual) return;
      var div = document.createElement('div'); div.className = 'rota-grupo';
      var html = '<h3>📍 ' + rota + ' <span class="tag uf">UF: ' + ufDe(lista[0]) + '</span> — ' + lista.reduce(function (s, p) { return s + pedidoRestante(p); }, 0) + ' fardos pendentes</h3>';
      html += '<div class="tablewrap"><table><thead><tr><th>Pedido</th><th>Cliente/Empresa</th><th>Cidade</th><th>UF</th><th>Item</th><th>Pedidos</th><th>Atendidos</th><th>Prioridade</th><th>Status</th></tr></thead><tbody>';
      lista.forEach(function (p) {
        var pr = p.prioridade === 'Alta' ? 'alta' : (p.prioridade === 'Baixa' ? 'baixa' : 'media');
        html += '<tr><td>' + p.numero + '</td><td>' + p.cliente + '</td><td>' + p.cidade + '</td><td><strong>' + ufDe(p) + '</strong></td><td>' + p.codigo + '</td><td>' + p.qtdFardos + '</td><td>' + (p.qtdAtendida || 0) + '</td>' +
          '<td><span class="tag ' + pr + '">' + p.prioridade + '</span></td><td><span class="tag ' + p.status + '">' + p.status + '</span></td></tr>';
      });
      html += '</tbody></table></div>';
      div.innerHTML = html;
      cont.appendChild(div);
    });
    renderUfsCarga();
  }

  /** Checkboxes de UF na tela Montar Carga: o analista compõe a rota com 1 a 3 estados. */
  function renderUfsCarga() {
    var cont = document.getElementById('carga-ufs');
    if (!cont) return;
    var ufs = ufsDosPedidos(state.pedidos.filter(function (p) { return pedidoRestante(p) > 0; }));
    // Mantém só seleções ainda válidas.
    state.ufsSel = state.ufsSel.filter(function (u) { return ufs.indexOf(u) >= 0; });
    cont.innerHTML = ufs.map(function (u) {
      var n = state.pedidos.filter(function (p) { return ufDe(p) === u && pedidoRestante(p) > 0; }).length;
      var cidades = {};
      state.pedidos.forEach(function (p) { if (ufDe(p) === u) cidades[p.cidade] = true; });
      var checked = state.ufsSel.indexOf(u) >= 0 ? ' checked' : '';
      return '<label class="uf-check"><input type="checkbox" data-uf="' + u + '"' + checked + '> <strong>' + u + '</strong> — ' + Object.keys(cidades).join(', ') + ' (' + n + ' pedidos pendentes)</label>';
    }).join('') || '<p class="msg">Nenhum pedido pendente.</p>';
    var info = document.getElementById('carga-ufs-info');
    if (info) info.textContent = state.ufsSel.length
      ? 'Rota desta carga: ' + state.ufsSel.join(' + ') + ' (' + state.ufsSel.length + ' de ' + MAX_ESTADOS_ROTA + ' estados)'
      : 'Selecione de 1 a ' + MAX_ESTADOS_ROTA + ' estados para compor a rota desta carga.';
  }

  function renderConfig() {
    document.getElementById('cfg-carreta-vol').value = state.config.carreta.volMax;
    document.getElementById('cfg-carreta-peso').value = state.config.carreta.pesoMax;
    document.getElementById('cfg-bitrem-vol').value = state.config.bitrem.volMax;
    document.getElementById('cfg-bitrem-peso').value = state.config.bitrem.pesoMax;
    document.getElementById('cfg-truck-vol').value = state.config.truck.volMax;
    document.getElementById('cfg-truck-peso').value = state.config.truck.pesoMax;
    var sel = document.getElementById('carga-veiculo');
    var selecionado = sel.value;
    sel.innerHTML = '<option value="carreta">Carreta Baú (' + fmt(state.config.carreta.volMax, 1) + ' m³ / ' + fmt(state.config.carreta.pesoMax) + ' kg)</option>' +
      '<option value="bitrem">Bitrem Baú (' + fmt(state.config.bitrem.volMax, 1) + ' m³ / ' + fmt(state.config.bitrem.pesoMax) + ' kg)</option>' +
      '<option value="truck">Truck Baú (' + fmt(state.config.truck.volMax, 1) + ' m³ / ' + fmt(state.config.truck.pesoMax) + ' kg)</option>';
    if (selecionado && state.config[selecionado]) sel.value = selecionado;
    preencherCamposCapacidade();
  }

  function renderHistorico() {
    var cont = document.getElementById('lista-historico');
    if (!state.cargas.length) { cont.innerHTML = '<p>Nenhuma carga confirmada ainda.</p>'; return; }
    cont.innerHTML = state.cargas.slice().reverse().map(function (c) {
      var itens = Object.keys(c.itens).map(function (cod) { return cod + ': ' + c.itens[cod] + ' fardos'; }).join(' · ');
      var tipo = c.tipo || 'Venda';
      var titulo, detalhe;
      if (tipo === 'Transferência') {
        titulo = '🔁 Transferência → ' + (c.destino || 'unidade/CD');
        detalhe = 'Tipo: <strong>Transferência</strong> (sem pedidos — saída direta do estoque)';
      } else {
        var ufsTxt = (c.ufs && c.ufs.length) ? c.ufs.join(', ') : '';
        titulo = '🛒 Venda — ' + c.rota;
        detalhe = 'Tipo: <strong>Venda</strong>' + (ufsTxt ? ' · Estados atendidos (UFs): <strong>' + ufsTxt + '</strong>' : '');
      }
      return '<div class="rota-grupo"><h3>' + c.data + ' — ' + titulo + ' · ' + c.veiculo + '</h3><p>' + detalhe + '<br>' + itens + '<br>Total: <strong>' + c.totalFardos + ' fardos</strong> · Volume: ' + fmt(c.volUsado, 2) + ' m³ (' + fmt(c.ocupacaoVol, 1) + '%) · Peso: ' + fmt(c.pesoUsado) + ' kg (' + fmt(c.ocupacaoPeso, 1) + '%)</p></div>';
    }).join('');
  }

  function renderCarga() {
    var draft = state.draft;
    var box = document.getElementById('carga-resultado');
    if (!draft) { box.classList.add('oculto'); return; }
    box.classList.remove('oculto');
    var veic = veiculoDoDraft(draft);
    var t = totaisCarga(draft.itens, state.estoque);
    var pctVol = veic.volMax ? (t.vol / veic.volMax) * 100 : 0;
    var pctPeso = veic.pesoMax ? (t.peso / veic.pesoMax) * 100 : 0;
    document.getElementById('txt-vol').textContent = fmt(t.vol, 2) + ' de ' + fmt(veic.volMax, 1) + ' m³ — ' + fmt(pctVol, 1) + '%';
    document.getElementById('txt-peso').textContent = fmt(t.peso) + ' de ' + fmt(veic.pesoMax) + ' kg — ' + fmt(pctPeso, 1) + '%';
    var bv = document.getElementById('barra-vol'); bv.style.width = Math.min(100, pctVol) + '%'; bv.className = 'preenchimento' + (pctVol > 100 ? ' alerta' : '');
    var bp = document.getElementById('barra-peso'); bp.style.width = Math.min(100, pctPeso) + '%'; bp.className = 'preenchimento peso' + (pctPeso > 100 ? ' alerta' : '');
    if (draft.tipo === 'transferencia') {
      document.getElementById('txt-fardos').textContent = t.fardos + ' fardos no total · Veículo: ' + veic.nome + ' · Transferência → ' + (draft.destino || '(informe a unidade/CD de destino)');
    } else {
      document.getElementById('txt-fardos').textContent = t.fardos + ' fardos no total · Veículo: ' + veic.nome + ' · Estados da rota: ' + (draft.ufs || []).join(' + ');
    }

    var isTransf = draft.tipo === 'transferencia';
    document.getElementById('revisao-venda').classList.toggle('oculto', isTransf);
    document.getElementById('selecao-transf').classList.toggle('oculto', !isTransf);
    document.getElementById('fora-wrap').classList.toggle('oculto', isTransf);
    if (isTransf) renderSelecaoTransf(draft); else renderRevisaoVenda(draft);

    var ul = document.getElementById('lista-fora');
    if (!draft.fora || !draft.fora.length) ul.innerHTML = '<li>Tudo que o analista selecionou coube e tinha estoque. 🎉</li>';
    else ul.innerHTML = draft.fora.map(function (f) {
      return '<li>Pedido #' + f.numero + ' (' + f.codigo + '): <strong>' + f.qtdFora + ' fardos de fora</strong> — ' + f.motivo + '. Ficam para a próxima carga.</li>';
    }).join('');
  }

  /** Etapa "Revisão do analista" (venda): cada pedido das UFs da rota, com incluir/excluir e +/−. */
  function renderRevisaoVenda(draft) {
    var tb = document.getElementById('tbody-carga');
    tb.innerHTML = '';
    var lista = pedidosDaSelecao(state.pedidos, draft.ufs);
    lista.sort(function (a, b) {
      var pa = ORDEM_PRIORIDADE[a.prioridade] != null ? ORDEM_PRIORIDADE[a.prioridade] : 1;
      var pb = ORDEM_PRIORIDADE[b.prioridade] != null ? ORDEM_PRIORIDADE[b.prioridade] : 1;
      if (pa !== pb) return pa - pb;
      return String(a.numero).localeCompare(String(b.numero), 'pt-BR', { numeric: true });
    });
    if (!lista.length) {
      tb.innerHTML = '<tr><td colspan="9">Nenhum pedido pendente nas UFs selecionadas.</td></tr>';
      return;
    }
    lista.forEach(function (p) {
      var it = itemPorCodigo(p.codigo);
      var naCarga = alocacaoDoPedido(draft, p.id);
      var tr = document.createElement('tr');
      if (!naCarga) tr.className = 'excluido';
      tr.innerHTML =
        '<td><input type="checkbox" data-incluir="' + p.id + '"' + (naCarga > 0 ? ' checked' : '') + '></td>' +
        '<td>#' + p.numero + '</td>' +
        '<td>' + p.cliente + '</td>' +
        '<td>' + p.cidade + '/<strong>' + ufDe(p) + '</strong></td>' +
        '<td>' + p.codigo + '<br><small>' + (it ? it.descricao : 'item não cadastrado') + '</small></td>' +
        '<td>' + pedidoRestante(p) + '</td>' +
        '<td><strong>' + naCarga + '</strong></td>' +
        '<td>' + fmt(naCarga * (it ? volumeItem(it) : 0), 3) + ' m³</td>' +
        '<td>' + fmt(naCarga * (it ? it.peso : 0)) + ' kg</td>' +
        '<td class="ajuste"><button class="btn mini" data-pmenos="' + p.id + '">−</button><button class="btn mini" data-pmais="' + p.id + '">+</button></td>';
      tb.appendChild(tr);
    });
  }

  /** Seleção de itens direto do estoque (transferência): sem nenhum pedido envolvido. */
  function renderSelecaoTransf(draft) {
    var tb = document.getElementById('tbody-transf');
    tb.innerHTML = '';
    state.estoque.forEach(function (it) {
      var naCarga = draft.itens[it.codigo] || 0;
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td>' + it.codigo + '<br><small>' + it.descricao + '</small></td>' +
        '<td>' + it.qtd + '</td>' +
        '<td><strong>' + naCarga + '</strong></td>' +
        '<td>' + fmt(naCarga * volumeItem(it), 3) + ' m³</td>' +
        '<td>' + fmt(naCarga * it.peso) + ' kg</td>' +
        '<td class="ajuste"><button class="btn mini" data-tmenos="' + it.codigo + '">−</button><button class="btn mini" data-tmais="' + it.codigo + '">+</button></td>';
      tb.appendChild(tr);
    });
  }

  function renderTudo() { renderPainel(); renderEstoque(); renderPedidos(); renderConfig(); renderHistorico(); renderCarga(); }

  /* ---- Montar carga: ajuste manual ---- */
  function recalcularFora(draft) {
    // Recalcula "o que ficou de fora" comparando os pedidos das UFs da rota com o que o analista deixou selecionado.
    if (draft.tipo !== 'venda') { draft.fora = []; return; }
    var alocadoPorPedido = {};
    draft.allocations.forEach(function (a) { alocadoPorPedido[a.pedidoId] = (alocadoPorPedido[a.pedidoId] || 0) + a.qtd; });
    var t = totaisCarga(draft.itens, state.estoque);
    var veic = veiculoDoDraft(draft);
    var fora = [];
    pedidosDaSelecao(state.pedidos, draft.ufs).forEach(function (p) {
      var falta = pedidoRestante(p) - (alocadoPorPedido[p.id] || 0);
      if (falta <= 0) return;
      var it = itemPorCodigo(p.codigo);
      var emEstoque = it ? it.qtd - (draft.itens[p.codigo] || 0) : 0;
      var motivo;
      if (!it) motivo = 'item não cadastrado no estoque';
      else if (emEstoque <= 0) motivo = 'sem estoque suficiente';
      else if (t.vol >= veic.volMax - 1e-9) motivo = 'sem espaço no baú (limite de volume/m³)';
      else if (t.peso >= veic.pesoMax - 1e-9) motivo = 'limite de peso do veículo';
      else motivo = alocadoPorPedido[p.id] ? 'atendimento parcial definido pelo analista' : 'não incluído pelo analista nesta carga';
      fora.push({ pedidoId: p.id, numero: p.numero, codigo: p.codigo, qtdFora: falta, motivo: motivo });
    });
    draft.fora = fora;
  }

  function sincronizarItens(draft) { draft.itens = itensDaSelecao(draft.allocations); }

  function alocacaoDoPedido(draft, pedidoId) {
    return draft.allocations.filter(function (a) { return a.pedidoId === pedidoId; }).reduce(function (s, a) { return s + a.qtd; }, 0);
  }

  /** Ajuste +/− POR PEDIDO na revisão do analista (venda). Bloqueia estouro de estoque, volume e peso. */
  function ajustarPedido(pedidoId, delta) {
    var draft = state.draft; if (!draft || draft.tipo !== 'venda') return;
    var p = state.pedidos.find(function (x) { return x.id === pedidoId; }); if (!p) return;
    var it = itemPorCodigo(p.codigo); if (!it) return;
    var atual = alocacaoDoPedido(draft, pedidoId);
    if (delta > 0) {
      if (atual + 1 > pedidoRestante(p)) { alert('O pedido #' + p.numero + ' só pede ' + pedidoRestante(p) + ' fardos restantes.'); return; }
      var novosItens = Object.assign({}, draft.itens); novosItens[p.codigo] = (novosItens[p.codigo] || 0) + 1;
      if (novosItens[p.codigo] > it.qtd) { alert('Sem estoque: só há ' + it.qtd + ' fardos de ' + p.codigo + '.'); return; }
      var t = totaisCarga(novosItens, state.estoque);
      var veic = veiculoDoDraft(draft);
      if (t.vol > veic.volMax + 1e-9) { alert('Estoura o volume do baú (' + fmt(veic.volMax, 1) + ' m³). Fardo é volumoso: o limite é o m³.'); return; }
      if (t.peso > veic.pesoMax + 1e-9) { alert('Estoura o peso máximo do veículo (' + fmt(veic.pesoMax) + ' kg).'); return; }
      var ex = draft.allocations.find(function (a) { return a.pedidoId === pedidoId; });
      if (ex) ex.qtd += 1; else draft.allocations.push({ pedidoId: pedidoId, codigo: p.codigo, qtd: 1 });
    } else {
      if (atual <= 0) return;
      for (var j = draft.allocations.length - 1; j >= 0; j--) {
        if (draft.allocations[j].pedidoId === pedidoId && draft.allocations[j].qtd > 0) {
          draft.allocations[j].qtd -= 1;
          if (draft.allocations[j].qtd === 0) draft.allocations.splice(j, 1);
          break;
        }
      }
    }
    sincronizarItens(draft);
    recalcularFora(draft);
    renderCarga();
  }

  /** Checkbox incluir/excluir um pedido inteiro da carga — decisão do analista. */
  function alternarPedido(pedidoId, incluir) {
    var draft = state.draft; if (!draft || draft.tipo !== 'venda') return;
    if (!incluir) {
      // Excluir o pedido retira TODOS os fardos dele da ocupação na hora.
      draft.allocations = draft.allocations.filter(function (a) { return a.pedidoId !== pedidoId; });
      sincronizarItens(draft); recalcularFora(draft); renderCarga();
      return;
    }
    var p = state.pedidos.find(function (x) { return x.id === pedidoId; }); if (!p) return;
    var it = itemPorCodigo(p.codigo);
    if (!it) { alert('Item ' + p.codigo + ' não cadastrado no estoque.'); renderCarga(); return; }
    var t = totaisCarga(draft.itens, state.estoque);
    var veic = veiculoDoDraft(draft);
    var volF = volumeItem(it);
    var porEstoque = it.qtd - (draft.itens[p.codigo] || 0);
    var porVolume = volF > 0 ? Math.floor((veic.volMax - t.vol + 1e-9) / volF) : pedidoRestante(p);
    var porPeso = it.peso > 0 ? Math.floor((veic.pesoMax - t.peso + 1e-9) / it.peso) : pedidoRestante(p);
    var entra = Math.min(pedidoRestante(p), porEstoque, porVolume, porPeso);
    if (entra <= 0) { alert('O pedido #' + p.numero + ' não cabe agora (estoque, volume ou peso no limite). Libere espaço ou exclua outro pedido.'); renderCarga(); return; }
    draft.allocations.push({ pedidoId: pedidoId, codigo: p.codigo, qtd: entra });
    sincronizarItens(draft); recalcularFora(draft); renderCarga();
  }

  /** Ajuste +/− de fardos direto do estoque na TRANSFERÊNCIA (sem pedidos). */
  function ajustarTransf(codigo, delta) {
    var draft = state.draft; if (!draft || draft.tipo !== 'transferencia') return;
    var it = itemPorCodigo(codigo); if (!it) return;
    var atual = draft.itens[codigo] || 0;
    if (delta > 0) {
      if (atual + 1 > it.qtd) { alert('Sem estoque: só há ' + it.qtd + ' fardos de ' + codigo + '.'); return; }
      var novosItens = Object.assign({}, draft.itens); novosItens[codigo] = atual + 1;
      var t = totaisCarga(novosItens, state.estoque);
      var veic = veiculoDoDraft(draft);
      if (t.vol > veic.volMax + 1e-9) { alert('Estoura o volume do baú (' + fmt(veic.volMax, 1) + ' m³).'); return; }
      if (t.peso > veic.pesoMax + 1e-9) { alert('Estoura o peso máximo do veículo (' + fmt(veic.pesoMax) + ' kg).'); return; }
      draft.itens = novosItens;
    } else {
      if (atual <= 0) return;
      draft.itens[codigo] = atual - 1;
      if (draft.itens[codigo] <= 0) delete draft.itens[codigo];
    }
    renderCarga();
  }

  /* ---- Downloads / uploads ---- */
  function baixar(nome, texto) {
    var blob = new Blob(['\ufeff' + texto], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nome; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 500);
  }

  function importarEstoque(texto) {
    var regs = parseCSV(texto); var novos = 0, atualizados = 0;
    regs.forEach(function (r) {
      var codigo = (r.codigo || '').toUpperCase(); if (!codigo) return;
      var dados = {
        descricao: r.descricao || codigo, unPorFardo: parseInt(r.unidades_por_fardo, 10) || 1,
        comp: numBR(r.comprimento_cm), larg: numBR(r.largura_cm), alt: numBR(r.altura_cm),
        peso: numBR(r.peso_kg), qtd: parseInt(r.quantidade_fardos, 10) || 0
      };
      var ex = itemPorCodigo(codigo);
      if (ex) { Object.assign(ex, dados); atualizados++; }
      else { state.estoque.push(Object.assign({ id: novoId(), codigo: codigo }, dados)); novos++; }
    });
    return { novos: novos, atualizados: atualizados };
  }

  function importarPedidos(texto) {
    var regs = parseCSV(texto); var novos = 0, ignorados = 0;
    regs.forEach(function (r) {
      var codigo = (r.codigo_item || r.codigo || '').toUpperCase();
      var it = itemPorCodigo(codigo);
      if (!it || !r.numero) { ignorados++; return; }
      state.pedidos.push({
        id: novoId(), numero: r.numero, cliente: r.cliente || 'Cliente', cidade: r.cidade || '', uf: (r.uf || '').toUpperCase(),
        codigo: codigo, skuId: it.id, qtdFardos: parseInt(r.quantidade_fardos, 10) || 0, qtdAtendida: 0,
        prioridade: r.prioridade || 'Média', status: 'pendente'
      });
      novos++;
    });
    return { novos: novos, ignorados: ignorados };
  }

  /* ---- Eventos ---- */
  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (x) { x.classList.remove('active'); });
      document.querySelectorAll('.tabpage').forEach(function (x) { x.classList.remove('active'); });
      b.classList.add('active');
      document.getElementById('tab-' + b.getAttribute('data-tab')).classList.add('active');
    });
  });

  document.getElementById('form-estoque').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var id = document.getElementById('est-id').value;
    var dados = {
      codigo: document.getElementById('est-codigo').value.trim().toUpperCase(),
      descricao: document.getElementById('est-descricao').value.trim(),
      unPorFardo: parseInt(document.getElementById('est-un').value, 10),
      comp: parseFloat(document.getElementById('est-comp').value), larg: parseFloat(document.getElementById('est-larg').value),
      alt: parseFloat(document.getElementById('est-alt').value), peso: parseFloat(document.getElementById('est-peso').value),
      qtd: parseInt(document.getElementById('est-qtd').value, 10)
    };
    if (id) { Object.assign(state.estoque.find(function (i) { return i.id === id; }), dados); }
    else state.estoque.push(Object.assign({ id: novoId() }, dados));
    ev.target.reset(); document.getElementById('est-id').value = '';
    salvar(); renderTudo();
  });
  ['est-comp', 'est-larg', 'est-alt'].forEach(function (id) {
    document.getElementById(id).addEventListener('input', function () {
      var c = parseFloat(document.getElementById('est-comp').value), l = parseFloat(document.getElementById('est-larg').value), a = parseFloat(document.getElementById('est-alt').value);
      document.getElementById('est-volume-preview').textContent = (c && l && a) ? 'Volume calculado do fardo: ' + fmt(volumeFardoM3(c, l, a), 4) + ' m³' : '';
    });
  });
  document.getElementById('tbody-estoque').addEventListener('click', function (ev) {
    var ed = ev.target.getAttribute('data-editar'), ex = ev.target.getAttribute('data-excluir');
    if (ed) {
      var it = state.estoque.find(function (i) { return i.id === ed; }); if (!it) return;
      document.getElementById('est-id').value = it.id; document.getElementById('est-codigo').value = it.codigo;
      document.getElementById('est-descricao').value = it.descricao; document.getElementById('est-un').value = it.unPorFardo;
      document.getElementById('est-comp').value = it.comp; document.getElementById('est-larg').value = it.larg;
      document.getElementById('est-alt').value = it.alt; document.getElementById('est-peso').value = it.peso;
      document.getElementById('est-qtd').value = it.qtd;
    }
    if (ex) {
      if (!confirm('Excluir este item do estoque?')) return;
      state.estoque = state.estoque.filter(function (i) { return i.id !== ex; });
      salvar(); renderTudo();
    }
  });

  document.getElementById('form-pedido').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var skuId = document.getElementById('ped-sku').value;
    var it = state.estoque.find(function (i) { return i.id === skuId; }); if (!it) return;
    state.pedidos.push({
      id: novoId(), numero: document.getElementById('ped-numero').value.trim(), cliente: document.getElementById('ped-cliente').value.trim(),
      cidade: document.getElementById('ped-cidade').value.trim(), uf: document.getElementById('ped-uf').value.trim().toUpperCase(),
      codigo: it.codigo, skuId: it.id, qtdFardos: parseInt(document.getElementById('ped-qtd').value, 10), qtdAtendida: 0,
      prioridade: document.getElementById('ped-prioridade').value, status: 'pendente'
    });
    ev.target.reset(); salvar(); renderTudo();
  });
  document.getElementById('filtro-rota').addEventListener('change', renderPedidos);
  document.getElementById('filtro-uf').addEventListener('change', renderPedidos);

  /* ---- Rota por estados (UF): no máximo 3 por carga ---- */
  document.getElementById('carga-ufs').addEventListener('change', function (ev) {
    var uf = ev.target.getAttribute('data-uf'); if (!uf) return;
    var msg = document.getElementById('carga-uf-msg');
    if (ev.target.checked) {
      if (state.ufsSel.indexOf(uf) < 0) {
        if (state.ufsSel.length >= MAX_ESTADOS_ROTA) {
          ev.target.checked = false;
          msg.textContent = '⚠ Uma carga pode juntar no máximo ' + MAX_ESTADOS_ROTA + ' estados. Desmarque um estado antes de incluir ' + uf + '.';
          return;
        }
        state.ufsSel.push(uf);
      }
    } else {
      state.ufsSel = state.ufsSel.filter(function (u) { return u !== uf; });
    }
    msg.textContent = '';
    state.draft = null; // mudou a rota: a seleção anterior não vale mais
    renderUfsCarga();
    renderCarga();
  });

  /* ---- Tipo de carga: Venda x Transferência ---- */
  function criarDraftTransf() {
    var chave = document.getElementById('carga-veiculo').value;
    var base = state.config[chave];
    var cap = validarCapacidade(document.getElementById('carga-vol').value, document.getElementById('carga-peso').value);
    state.draft = {
      tipo: 'transferencia', destino: (document.getElementById('transf-destino').value || '').trim(),
      veiculoChave: chave, veiculoNome: base.nome,
      volMax: cap.ok ? cap.volMax : base.volMax, pesoMax: cap.ok ? cap.pesoMax : base.pesoMax,
      allocations: [], itens: {}, fora: [], ufs: []
    };
  }
  document.querySelectorAll('input[name="tipo-carga"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      state.tipoCarga = radio.value;
      document.getElementById('painel-venda').classList.toggle('oculto', state.tipoCarga !== 'venda');
      document.getElementById('painel-transf').classList.toggle('oculto', state.tipoCarga !== 'transferencia');
      state.draft = null;
      if (state.tipoCarga === 'transferencia') criarDraftTransf();
      document.getElementById('confirm-msg').textContent = '';
      renderCarga();
    });
  });
  document.getElementById('transf-destino').addEventListener('input', function () {
    if (state.draft && state.draft.tipo === 'transferencia') {
      state.draft.destino = this.value.trim();
      renderCarga();
    }
  });

  document.getElementById('carga-veiculo').addEventListener('change', function () {
    state.draft = null;
    preencherCamposCapacidade();
    if (state.tipoCarga === 'transferencia') criarDraftTransf();
    renderCarga();
  });
  ['carga-vol', 'carga-peso'].forEach(function (id) {
    document.getElementById(id).addEventListener('input', function () {
      // Se já há uma carga montada, a capacidade digitada passa a valer na hora.
      var draft = state.draft; if (!draft) return;
      var res = validarCapacidade(document.getElementById('carga-vol').value, document.getElementById('carga-peso').value);
      var msg = document.getElementById('carga-cap-msg');
      if (!res.ok) { msg.textContent = '⚠ ' + res.erro; return; }
      msg.textContent = '';
      draft.volMax = res.volMax; draft.pesoMax = res.pesoMax;
      recalcularFora(draft);
      renderCarga();
    });
  });

  document.getElementById('btn-sugerir').addEventListener('click', function () {
    // Rota = 1 a 3 estados selecionados pelo analista (a 4ª UF nem entra: é bloqueada nos checkboxes).
    var sel = validarSelecaoUfs(state.ufsSel);
    var msgUf = document.getElementById('carga-uf-msg');
    if (!sel.ok) { msgUf.textContent = '⚠ ' + sel.erro; return; }
    msgUf.textContent = '';
    var chave = document.getElementById('carga-veiculo').value;
    var cap = lerCapacidadeDigitada();
    if (!cap) return; // capacidade inválida: aviso mostrado, carga não é montada
    var veiculo = veiculoComCapacidade(state.config[chave], cap.volMax, cap.pesoMax);
    var res = sugerirCarga(state.pedidos, state.estoque, sel.ufs, veiculo);
    // Rótulo da rota: cidades/UFs dos pedidos pendentes das UFs escolhidas.
    var rotasSel = {};
    pedidosDaSelecao(state.pedidos, sel.ufs).forEach(function (p) { rotasSel[rotaDe(p)] = true; });
    state.draft = {
      tipo: 'venda', ufs: sel.ufs, rota: Object.keys(rotasSel).sort().join(' · ') || sel.ufs.join(' + '),
      veiculoChave: chave, veiculoNome: veiculo.nome, volMax: cap.volMax, pesoMax: cap.pesoMax,
      allocations: res.allocations, itens: res.itens, fora: res.fora
    };
    document.getElementById('confirm-msg').textContent = '';
    renderCarga();
  });
  document.getElementById('tbody-carga').addEventListener('click', function (ev) {
    var mais = ev.target.getAttribute('data-pmais'), menos = ev.target.getAttribute('data-pmenos');
    if (mais) ajustarPedido(mais, 1);
    if (menos) ajustarPedido(menos, -1);
  });
  document.getElementById('tbody-carga').addEventListener('change', function (ev) {
    var ped = ev.target.getAttribute('data-incluir'); if (!ped) return;
    alternarPedido(ped, ev.target.checked);
  });
  document.getElementById('tbody-transf').addEventListener('click', function (ev) {
    var mais = ev.target.getAttribute('data-tmais'), menos = ev.target.getAttribute('data-tmenos');
    if (mais) ajustarTransf(mais, 1);
    if (menos) ajustarTransf(menos, -1);
  });

  document.getElementById('btn-confirmar').addEventListener('click', function () {
    var draft = state.draft; if (!draft) return;
    var t = totaisCarga(draft.itens, state.estoque);
    if (t.fardos === 0) { alert('A carga está vazia. Selecione pedidos (venda) ou fardos do estoque (transferência) antes de confirmar.'); return; }
    var veic = veiculoDoDraft(draft);
    if (t.vol > veic.volMax + 1e-9 || t.peso > veic.pesoMax + 1e-9) {
      alert('A seleção atual estoura a capacidade digitada do veículo (' + fmt(veic.volMax, 1) + ' m³ / ' + fmt(veic.pesoMax) + ' kg). Ajuste a seleção ou a capacidade.');
      return;
    }

    if (draft.tipo === 'transferencia') {
      var destino = (draft.destino || '').trim();
      if (!destino) { alert('Informe a unidade/CD de destino da transferência (ex.: CD Uberlândia).'); return; }
      var val = validarSelecaoTransferencia(draft.itens, state.estoque);
      if (!val.ok) { alert(val.erro); return; }
      try {
        state.estoque = aplicarBaixaEstoque(state.estoque, draft.itens);
      } catch (e) { alert(e.message); return; }
      // Transferência NÃO mexe em pedidos: é saída direta do estoque para outra unidade/CD.
      state.config = aplicarCapacidadePadrao(state.config, draft.veiculoChave, draft.volMax, draft.pesoMax);
      state.cargas.push({
        id: novoId(), data: new Date().toLocaleString('pt-BR'), tipo: 'Transferência', destino: destino,
        rota: 'Transferência → ' + destino, ufs: [], veiculo: veic.nome,
        itens: Object.assign({}, draft.itens), totalFardos: t.fardos, volUsado: t.vol, pesoUsado: t.peso,
        ocupacaoVol: veic.volMax ? (t.vol / veic.volMax) * 100 : 0, ocupacaoPeso: veic.pesoMax ? (t.peso / veic.pesoMax) * 100 : 0
      });
      state.draft = null;
      salvar(); renderTudo();
      alert('Transferência confirmada! ' + t.fardos + ' fardos baixados do estoque para ' + destino + '. Exporte a planilha de estoque atualizada no Painel.');
      document.querySelector('[data-tab="historico"]').click();
      return;
    }

    // VENDA: baixa no estoque + atendimento dos pedidos selecionados pelo analista.
    try {
      state.estoque = aplicarBaixaEstoque(state.estoque, draft.itens);
    } catch (e) { alert(e.message); return; }
    state.pedidos = aplicarAtendimentoPedidos(state.pedidos, draft.allocations);
    // A capacidade digitada nesta montagem vira o novo padrão deste veículo.
    state.config = aplicarCapacidadePadrao(state.config, draft.veiculoChave, draft.volMax, draft.pesoMax);
    state.cargas.push({
      id: novoId(), data: new Date().toLocaleString('pt-BR'), tipo: 'Venda', rota: draft.rota, ufs: (draft.ufs || []).slice(),
      veiculo: veic.nome,
      itens: Object.assign({}, draft.itens), totalFardos: t.fardos, volUsado: t.vol, pesoUsado: t.peso,
      ocupacaoVol: veic.volMax ? (t.vol / veic.volMax) * 100 : 0, ocupacaoPeso: veic.pesoMax ? (t.peso / veic.pesoMax) * 100 : 0
    });
    state.draft = null;
    salvar(); renderTudo();
    document.getElementById('confirm-msg').textContent = '';
    alert('Carga confirmada! Estoque atualizado automaticamente (' + t.fardos + ' fardos baixados) e pedidos marcados. Exporte a planilha de estoque atualizada no Painel.');
    document.querySelector('[data-tab="historico"]').click();
  });

  document.getElementById('form-config').addEventListener('submit', function (ev) {
    ev.preventDefault();
    state.config.carreta.volMax = parseFloat(document.getElementById('cfg-carreta-vol').value);
    state.config.carreta.pesoMax = parseFloat(document.getElementById('cfg-carreta-peso').value);
    state.config.bitrem.volMax = parseFloat(document.getElementById('cfg-bitrem-vol').value);
    state.config.bitrem.pesoMax = parseFloat(document.getElementById('cfg-bitrem-peso').value);
    state.config.truck.volMax = parseFloat(document.getElementById('cfg-truck-vol').value);
    state.config.truck.pesoMax = parseFloat(document.getElementById('cfg-truck-peso').value);
    state.draft = null;
    salvar(); renderTudo();
    document.getElementById('config-msg').textContent = 'Configurações salvas.';
  });

  document.getElementById('btn-modelo-estoque').addEventListener('click', function () { baixar('modelo-estoque.csv', modeloCSVEstoque()); });
  document.getElementById('btn-modelo-pedidos').addEventListener('click', function () { baixar('modelo-pedidos.csv', modeloCSVpedidos()); });
  document.getElementById('btn-exportar-estoque').addEventListener('click', function () { baixar('estoque-atualizado.csv', gerarCSVEstoque(state.estoque)); });
  document.getElementById('btn-apagar-exemplos').addEventListener('click', function () {
    if (!confirm('Apagar os produtos e pedidos de exemplo? Itens cadastrados por você e o histórico de cargas são mantidos.')) return;
    var codsExemplo = {};
    state.estoque.filter(function (i) { return i.exemplo; }).forEach(function (i) { codsExemplo[i.codigo] = true; });
    state.estoque = state.estoque.filter(function (i) { return !i.exemplo; });
    state.pedidos = state.pedidos.filter(function (p) { return !p.exemplo && !codsExemplo[p.codigo]; });
    state.draft = null; salvar(); renderTudo();
  });
  function lerArquivo(input, fn) {
    var f = input.files[0]; if (!f) return;
    var leitor = new FileReader();
    leitor.onload = function () { fn(String(leitor.result)); };
    leitor.readAsText(f, 'UTF-8');
  }
  document.getElementById('file-estoque').addEventListener('change', function () {
    lerArquivo(this, function (texto) {
      var r = importarEstoque(texto); salvar(); renderTudo();
      document.getElementById('import-msg').textContent = 'Estoque importado: ' + r.novos + ' novos, ' + r.atualizados + ' atualizados.';
    });
  });
  document.getElementById('file-pedidos').addEventListener('change', function () {
    lerArquivo(this, function (texto) {
      var r = importarPedidos(texto); salvar(); renderTudo();
      document.getElementById('import-msg').textContent = 'Pedidos importados: ' + r.novos + ' novos, ' + r.ignorados + ' ignorados (item não cadastrado ou sem número).';
    });
  });

  carregar();
  renderTudo();
}
