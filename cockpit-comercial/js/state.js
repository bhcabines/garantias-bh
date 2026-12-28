/* ============================================================================
   COCKPIT COMERCIAL — state.js
   Única camada que toca localStorage ("banco de dados" local). Nenhum outro
   arquivo deste módulo deve chamar localStorage diretamente.
   ============================================================================ */
window.Cockpit = window.Cockpit || {};

Cockpit.State = (function () {
  const SETORES = ['TELEMARKETING', 'BALCAO', 'ECOMMERCE', 'APOIO'];
  const SETOR_LABELS = { TELEMARKETING: 'Telemarketing', BALCAO: 'Balcão', ECOMMERCE: 'E-commerce', APOIO: 'Apoio' };
  function setorLabel(s) { return SETOR_LABELS[s] || s || '—'; }

  // Paleta por setor (badge bg/fg + cor sólida do gráfico). Cicla se houver mais
  // setores do que cores cadastradas — nunca quebra ao adicionar um novo setor.
  const SETOR_PALETA = [
    { bg: 'rgba(234,91,12,.08)', fg: '#EA5B0C', chart: '#EA5B0C' }, // Telemarketing
    { bg: '#f3f4f6',             fg: '#515053', chart: '#F2A365' }, // Balcão
    { bg: '#eff6ff',             fg: '#1d4ed8', chart: '#2563EB' }, // E-commerce
    { bg: '#f0fdf4',             fg: '#15803d', chart: '#16A34A' }  // Apoio
  ];
  function setorCor(s) {
    const idx = SETORES.indexOf(s);
    return SETOR_PALETA[idx >= 0 ? idx % SETOR_PALETA.length : 0];
  }
  function setorBadgeHtml(s) {
    if (!s) return '<span class="badge-setor" style="background:#f3f4f6;color:#999">Setor pendente</span>';
    const c = setorCor(s);
    return '<span class="badge-setor" style="background:' + c.bg + ';color:' + c.fg + '">' + setorLabel(s) + '</span>';
  }

  // Status do vendedor — "férias" existe desde já no cadastro; o efeito dela sobre
  // metas diárias será definido depois (ver seção correspondente no cadastro).
  const STATUS_VENDEDOR = ['ativo', 'inativo', 'ferias'];
  const STATUS_LABELS = { ativo: 'Ativo', inativo: 'Inativo', ferias: 'Férias' };
  function statusLabel(s) { return STATUS_LABELS[s] || s || '—'; }

  const LS_CONFIG = 'cockpit_config';
  const LS_VENDEDORES = 'cockpit_vendedores';
  const LS_VENDAS = 'cockpit_vendas';

  function getConfig() {
    try { return JSON.parse(localStorage.getItem(LS_CONFIG)) || {}; }
    catch (e) { return {}; }
  }
  function saveConfigLocal(obj) {
    localStorage.setItem(LS_CONFIG, JSON.stringify(obj || {}));
  }

  function getVendedores() {
    try {
      const arr = JSON.parse(localStorage.getItem(LS_VENDEDORES)) || [];
      // Compatibilidade com cadastros antigos que só tinham o booleano "ativo".
      return arr.map(function (v) {
        if (!v.status) v.status = v.ativo === false ? 'inativo' : 'ativo';
        return v;
      });
    } catch (e) { return []; }
  }
  function saveVendedoresLocal(arr) {
    localStorage.setItem(LS_VENDEDORES, JSON.stringify(arr || []));
  }

  function getVendas() {
    try { return JSON.parse(localStorage.getItem(LS_VENDAS)) || []; }
    catch (e) { return []; }
  }
  function saveVendasLocal(arr) {
    localStorage.setItem(LS_VENDAS, JSON.stringify(arr || []));
  }

  // Versões anteriores das metas (neste aparelho): antes de alterar, excluir ou
  // restaurar um mês, e quando o servidor troca um mês que este aparelho tinha
  // diferente. Guarda as 40 mais recentes.
  const LS_VERSOES_METAS = 'cockpit_metas_versoes';
  function getVersoesMetas() {
    try { return JSON.parse(localStorage.getItem(LS_VERSOES_METAS)) || []; }
    catch (e) { return []; }
  }
  function guardarVersaoMeta(chave, item, motivo) {
    if (!item || typeof item !== 'object') return;
    const lista = getVersoesMetas();
    const json = JSON.stringify(item);
    if (lista.some(function (h) { return h.chave === chave && JSON.stringify(h.item) === json; })) return;
    lista.unshift({ chave: chave, item: item, motivo: motivo, em: new Date().toISOString() });
    try { localStorage.setItem(LS_VERSOES_METAS, JSON.stringify(lista.slice(0, 40))); } catch (e) {}
  }

  // Agenda (contatos do Caçador de Cliente): última lista carregada, pra
  // abrir sem internet, e as alterações que ainda não subiram pro servidor
  // ({ id: { por: código do vendedor ou '', mudancas: {...} } }).
  // try/catch: com o armazenamento cheio, a agenda segue só em memória.
  const LS_AGENDA = 'cockpit_agenda';
  const LS_AGENDA_PENDENTES = 'cockpit_agenda_pendentes';

  function getAgendaLocal() {
    try { return JSON.parse(localStorage.getItem(LS_AGENDA)) || { dono: '', contatos: [] }; }
    catch (e) { return { dono: '', contatos: [] }; }
  }
  function saveAgendaLocal(obj) {
    try { localStorage.setItem(LS_AGENDA, JSON.stringify(obj)); } catch (e) {}
  }
  function getAgendaPendentes() {
    try { return JSON.parse(localStorage.getItem(LS_AGENDA_PENDENTES)) || {}; }
    catch (e) { return {}; }
  }
  function saveAgendaPendentes(obj) {
    try { localStorage.setItem(LS_AGENDA_PENDENTES, JSON.stringify(obj || {})); } catch (e) {}
  }

  // Atualiza o cache local após uma importação bem-sucedida, sem precisar
  // refazer o fetch completo do histórico no Apps Script.
  function upsertVendasForDate(dataStr, novasLinhas) {
    const atuais = getVendas().filter(function (row) { return String(row.data) !== String(dataStr); });
    const atualizado = atuais.concat(novasLinhas);
    saveVendasLocal(atualizado);
    return atualizado;
  }

  return {
    SETORES: SETORES,
    SETOR_LABELS: SETOR_LABELS,
    setorLabel: setorLabel,
    setorCor: setorCor,
    setorBadgeHtml: setorBadgeHtml,
    STATUS_VENDEDOR: STATUS_VENDEDOR,
    STATUS_LABELS: STATUS_LABELS,
    statusLabel: statusLabel,
    getConfig: getConfig,
    saveConfigLocal: saveConfigLocal,
    getVersoesMetas: getVersoesMetas,
    guardarVersaoMeta: guardarVersaoMeta,
    getVendedores: getVendedores,
    saveVendedoresLocal: saveVendedoresLocal,
    getVendas: getVendas,
    saveVendasLocal: saveVendasLocal,
    upsertVendasForDate: upsertVendasForDate,
    getAgendaLocal: getAgendaLocal,
    saveAgendaLocal: saveAgendaLocal,
    getAgendaPendentes: getAgendaPendentes,
    saveAgendaPendentes: saveAgendaPendentes
  };
})();
