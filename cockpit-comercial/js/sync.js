/* ============================================================================
   COCKPIT COMERCIAL — sync.js
   Integração com o Google Apps Script já usado pelos outros módulos (mesma
   URL, novas ações). Servidor sempre "vence" o cache local quando os dois
   existem, igual ao padrão de gestao-custos/script.js.

   Proteção (Usuarios.gs no Apps Script): toda chamada leva a "sessao" do
   login do menu principal — sem ela o servidor não entrega nem grava nada
   do Cockpit — e a gravação leva também a chave da Administração do Cockpit
   (vale 6 horas; venceu, pede a senha de novo e reenvia sozinho).
   ============================================================================ */
window.Cockpit = window.Cockpit || {};

Cockpit.Sync = (function () {
  const SYNC_URL = 'https://script.google.com/macros/s/AKfycbwDQZ4dAfEJ9eZs0CV4ceRvj6Pe_QNTaVuuZwT6285JWhcmlL-mpYR_YK7A6ikVkS27/exec';

  function sessaoAtual() {
    try { return (JSON.parse(localStorage.getItem('auth_session') || 'null') || {}).sessao || ''; } catch (e) { return ''; }
  }

  function escapar(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  // Fora do horário do Cockpit: uma tela por cima de tudo (até do que está guardado
  // no aparelho). A conferência de 5 em 5 minutos do main.js recarrega a página
  // quando o horário volta.
  let foraDoHorario = false;
  function estaForaDoHorario() { return foraDoHorario; }
  function recarregar() { location.reload(); }
  function mostrarForaDoHorario(msg) {
    foraDoHorario = true;
    const el = document.getElementById('foraDoHorario');
    if (!el) return;
    el.querySelector('.fh-msg').textContent = msg;
    el.style.display = 'flex';
  }

  // Fora do horário: tela por cima de tudo. Login sem sessão (feito antes da
  // proteção) ou sem o Cockpit liberado: aviso no topo. Nos dois casos a resposta não é usada.
  function conferir(r) {
    if (r && r.foraDoHorario) {
      mostrarForaDoHorario(r.erro || 'Fora do horário do Cockpit.');
      throw new Error(r.erro || 'fora do horário');
    }
    if (r && r.semLogin) {
      const el = document.getElementById('avisoLogin');
      if (el) {
        el.innerHTML = '🔒 ' + escapar(r.erro || 'Entre de novo no sistema.') + ' <a href="../index.html">Ir pro menu principal</a>';
        el.style.display = 'block';
      }
      throw new Error(r.erro || 'sem login');
    }
    return r;
  }

  function enviar(payload) {
    const corpo = Object.assign({}, payload, { sessao: sessaoAtual(), chaveCockpit: sessionStorage.getItem('cockpit_admin_chave') || '' });
    return fetch(SYNC_URL, { method: 'POST', body: JSON.stringify(corpo) }).then(function (r) { return r.json(); });
  }
  function post(payload) {
    return enviar(payload).then(function (r) {
      if (!r || !r.semChaveCockpit) return conferir(r);
      // A senha da Administração do Cockpit venceu: pede de novo e reenvia o mesmo dado.
      return new Promise(function (ok, falha) {
        Cockpit.Auth.esquecer();
        Cockpit.Auth.requireUnlock(
          function () { enviar(payload).then(conferir).then(ok, falha); },
          function () { falha(new Error('Gravação cancelada: sem a senha da Administração.')); }
        );
      });
    });
  }
  function get(action) {
    return fetch(SYNC_URL + '?action=' + action + '&sessao=' + encodeURIComponent(sessaoAtual()) + '&t=' + Date.now())
      .then(function (r) { return r.json(); })
      .then(conferir);
  }

  function fetchConfig() { return get('getCockpitConfig'); }
  function pushConfig(configObj) {
    return post({ action: 'saveCockpitConfig', data: configObj, nome: Cockpit.Auth.currentUserName() });
  }

  function fetchVendedores() { return get('getCockpitVendedores'); }
  function pushVendedores(arr) {
    return post({ action: 'saveCockpitVendedores', data: arr, nome: Cockpit.Auth.currentUserName() });
  }

  function fetchVendas() { return get('getCockpitVendas'); }
  function pushVendas(dataStr, rows, modo) {
    return post({
      action: 'saveCockpitVendas',
      data: { data: dataStr, rows: rows, modo: modo },
      nome: Cockpit.Auth.currentUserName()
    });
  }
  function deleteVendas(dataStr) {
    return post({ action: 'deleteCockpitVendas', data: { data: dataStr }, nome: Cockpit.Auth.currentUserName() });
  }

  // Agenda: contatos do banco do Caçador de Cliente. Com o código, o Apps
  // Script devolve só os do vendedor; ao salvar, "porVendedor" faz ele recusar
  // contato que não é desse vendedor (gestor manda sem, e pode mexer em todos).
  function fetchAgenda(codigoVendedor) {
    return fetch(SYNC_URL + '?action=getBancoCacador&vendedor=' + encodeURIComponent(codigoVendedor) + '&t=' + Date.now())
      .then(function (r) { return r.json(); });
  }
  function pushAgenda(lista, porVendedor) {
    const payload = { action: 'atualizarEmpresasCacador', data: lista, nome: Cockpit.Auth.currentUserName() };
    if (porVendedor) payload.porVendedor = porVendedor;
    return post(payload);
  }

  return {
    SYNC_URL: SYNC_URL,
    estaForaDoHorario: estaForaDoHorario,
    recarregar: recarregar,
    fetchConfig: fetchConfig,
    pushConfig: pushConfig,
    fetchVendedores: fetchVendedores,
    pushVendedores: pushVendedores,
    fetchVendas: fetchVendas,
    pushVendas: pushVendas,
    deleteVendas: deleteVendas,
    fetchAgenda: fetchAgenda,
    pushAgenda: pushAgenda
  };
})();
