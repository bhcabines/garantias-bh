/* ============================================================================
   COCKPIT COMERCIAL — auth.js
   Gate de senha específico para o painel de Administração deste módulo.
   Separado da senha de login global (index.html raiz) de propósito: quem tem
   o módulo liberado pelo menu não deve, por isso só, enxergar Configuração/
   Importação — só quem souber essa segunda senha.
   A senha não fica neste arquivo (o site é público): o Apps Script confere
   (Usuarios.gs, ação usuariosConferirCockpit).
   ============================================================================ */
window.Cockpit = window.Cockpit || {};

Cockpit.Auth = (function () {
  const SESSION_KEY = 'cockpit_admin_unlocked';
  // Chave que o servidor devolve com a senha certa: vai junto em toda gravação (vale 6 horas).
  const CHAVE_KEY = 'cockpit_admin_chave';

  function isUnlocked() {
    return sessionStorage.getItem(SESSION_KEY) === '1' && !!sessionStorage.getItem(CHAVE_KEY);
  }

  // Chave venceu no servidor: volta a pedir a senha.
  function esquecer() {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(CHAVE_KEY);
  }

  // Resolve { ok, erro }. Sem Content-Type de propósito (ver sync.js).
  function tryUnlock(senha) {
    return fetch(Cockpit.Sync.SYNC_URL, { method: 'POST', body: JSON.stringify({ action: 'usuariosConferirCockpit', senha: senha.trim() }) })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (r && r.ok === true) {
          sessionStorage.setItem(SESSION_KEY, '1');
          if (r.chave) sessionStorage.setItem(CHAVE_KEY, r.chave);
          return { ok: true };
        }
        return { ok: false, erro: (r && r.erro) || 'Senha incorreta.' };
      })
      .catch(function () { return { ok: false, erro: 'Sem conexão com o servidor. Tente de novo.' }; });
  }

  // Abre o modal de senha se necessário; chama onSuccess() quando liberado
  // (imediatamente, se já desbloqueado nesta aba) e onCancel() se a pessoa desistir.
  function requireUnlock(onSuccess, onCancel) {
    if (isUnlocked()) { onSuccess(); return; }

    const modal = document.getElementById('modalSenhaAdmin');
    const input = document.getElementById('senhaAdminInput');
    const erro = document.getElementById('senhaAdminErro');

    erro.style.display = 'none';
    input.value = '';
    modal.classList.add('open');
    setTimeout(function () { input.focus(); }, 50);

    let conferindo = false;
    function confirmar() {
      if (conferindo) return;
      conferindo = true;
      erro.style.display = 'none';
      tryUnlock(input.value).then(function (r) {
        conferindo = false;
        if (r.ok) {
          modal.classList.remove('open');
          limpar();
          onSuccess();
        } else {
          erro.textContent = r.erro;
          erro.style.display = 'block';
          input.value = '';
          input.focus();
        }
      });
    }
    function cancelar() {
      modal.classList.remove('open');
      limpar();
      if (onCancel) onCancel();
    }
    function limpar() {
      document.getElementById('btnConfirmarSenhaAdmin').removeEventListener('click', confirmar);
      document.getElementById('btnCancelarSenhaAdmin').removeEventListener('click', cancelar);
      document.getElementById('closeModalSenhaAdmin').removeEventListener('click', cancelar);
      input.removeEventListener('keydown', onEnter);
    }
    function onEnter(e) { if (e.key === 'Enter') confirmar(); }

    document.getElementById('btnConfirmarSenhaAdmin').addEventListener('click', confirmar);
    document.getElementById('btnCancelarSenhaAdmin').addEventListener('click', cancelar);
    document.getElementById('closeModalSenhaAdmin').addEventListener('click', cancelar);
    input.addEventListener('keydown', onEnter);
  }

  function currentUserName() {
    try {
      const s = JSON.parse(localStorage.getItem('auth_session') || 'null');
      return s && s.nome ? s.nome : '—';
    } catch (e) { return '—'; }
  }

  return {
    isUnlocked: isUnlocked,
    esquecer: esquecer,
    requireUnlock: requireUnlock,
    tryUnlock: tryUnlock,
    currentUserName: currentUserName
  };
})();
