/* ============================================================================
   COCKPIT COMERCIAL — main.js
   Bootstrap: carrega dados (servidor vence o cache local, mesmo padrão de
   gestao-custos/script.js), religa a navegação entre os dois painéis e
   inicializa os dois módulos de dashboard.

   Exceção importante ao "servidor vence": se o servidor voltar vazio mas o
   navegador já tiver dados locais, isso quase sempre significa que um envio
   anterior falhou silenciosamente (ex.: implantação do Apps Script desatualizada)
   — nesse caso, em vez de apagar o que só existe localmente, reenviamos o dado
   local para o servidor. Foi exatamente isso que apagou o cadastro de
   vendedores da primeira vez; essa proteção evita que se repita.
   ============================================================================ */
(function () {
  function setHeaderDate() {
    const el = document.getElementById('headerDate');
    if (el) {
      el.textContent = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
    }
  }

  function setSyncIndicador(texto, esconderDepois) {
    const el = document.getElementById('syncIndicador');
    if (!el) return;
    el.textContent = texto;
    el.style.display = 'block';
    if (esconderDepois) setTimeout(function () { el.style.display = 'none'; }, esconderDepois);
  }

  function carregarDadosDoServidor() {
    setSyncIndicador('🔄 Sincronizando...');
    return Promise.all([
      Cockpit.Sync.fetchConfig().catch(function () { return null; }),
      Cockpit.Sync.fetchVendedores().catch(function () { return null; }),
      Cockpit.Sync.fetchVendas().catch(function () { return null; })
    ]).then(function (res) {
      const config = res[0];
      const vendedores = res[1];
      const vendasResp = res[2];

      if (config && typeof config === 'object') {
        if (Object.keys(config).length === 0 && Object.keys(Cockpit.State.getConfig()).length > 0) {
          Cockpit.Sync.pushConfig(Cockpit.State.getConfig()).catch(function () {});
        } else {
          const local = Cockpit.State.getConfig();
          Object.keys(local).forEach(function (k) {
            if (JSON.stringify(local[k]) !== JSON.stringify(config[k])) Cockpit.State.guardarVersaoMeta(k, local[k], 'trocada pela versão do servidor');
          });
          Cockpit.State.saveConfigLocal(config);
        }
      }

      if (Array.isArray(vendedores)) {
        if (vendedores.length === 0 && Cockpit.State.getVendedores().length > 0) {
          Cockpit.Sync.pushVendedores(Cockpit.State.getVendedores()).catch(function () {});
        } else {
          Cockpit.State.saveVendedoresLocal(vendedores);
        }
      }

      if (vendasResp && vendasResp.ok && Array.isArray(vendasResp.data)) {
        // Números vêm do Google Sheets como valores já numéricos/strings; normaliza os campos de valor.
        const linhas = vendasResp.data.map(function (r) {
          const out = Object.assign({}, r);
          ['vendas','metaDiariaErp','numVendas','qtdVendida','ticketMedio','devolucoes','percDevol','percDescMedio',
           'percMargemLucro','projecao','lucro','custo','percMarkup','bmVendas','bmMediaDiaria','bmTicketMedio',
           'bmQtdMedia','bmPercDevol','bmPercDesc','bmPercMargem'].forEach(function (campo) {
            out[campo] = Number(out[campo]) || 0;
          });
          return out;
        });
        Cockpit.State.saveVendasLocal(linhas);
      }
      setSyncIndicador('✅ Sincronizado', 2000);
    }).catch(function () {
      setSyncIndicador('⚠️ Offline — usando dados locais', 3000);
    });
  }

  function switchView(viewName) {
    document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.view === viewName); });
    document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + viewName); });
    // Sempre que abre, busca a agenda de novo: o Caçador pode ter distribuído contatos.
    if (viewName === 'agenda') Cockpit.Agenda.abrir();
  }

  function wireNav() {
    document.querySelectorAll('.nav-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        // Agenda: o vendedor entra direto na dele; quem não é vendedor só vê
        // a agenda dos outros com a senha da Administração.
        const agendaDeGestor = btn.dataset.view === 'agenda' && !Cockpit.DashboardIndividual.vendedorAtual();
        if (btn.dataset.view === 'admin' || agendaDeGestor) {
          Cockpit.Auth.requireUnlock(function () { switchView(btn.dataset.view); });
        } else {
          switchView(btn.dataset.view);
        }
      });
    });
  }

  // Quem faz login com um nome que bate com um vendedor do cadastro ganha a aba
  // "Minha Visão" (e começa nela) e continua vendo a "Visão Geral" normalmente —
  // só a Administração fica escondida pra essa pessoa. Quem não bate com nenhum
  // vendedor (gestores/admin) não vê a aba "Minha Visão".
  function aplicarRestricaoDeAcessoIndividual() {
    const souVendedor = !!Cockpit.DashboardIndividual.vendedorAtual();
    const navAdmin = document.querySelector('.nav-btn[data-view="admin"]');
    const navIndividual = document.getElementById('navBtnIndividual');

    navIndividual.style.display = souVendedor ? 'flex' : 'none';
    if (souVendedor) {
      navAdmin.style.display = 'none';
      // Só leva pra "Minha Visão" quem ainda está na tela inicial (ou na
      // Administração, que vendedor não vê): quem já abriu a Agenda antes de os
      // dados chegarem continua nela, sem perder o que estava digitando.
      const atual = document.querySelector('.view.active');
      if (!atual || atual.id === 'view-geral' || atual.id === 'view-admin') switchView('individual');
    }
  }

  // De 5 em 5 minutos pergunta ao servidor se ainda está no horário do Cockpit:
  // quem deixou a página aberta depois das 18h vê a tela de "fora do horário";
  // quando o horário volta, a página recarrega com os dados de agora.
  function conferirHorario() {
    const estavaFora = Cockpit.Sync.estaForaDoHorario();
    Cockpit.Sync.fetchConfig().then(function () {
      if (estavaFora) Cockpit.Sync.recarregar();
    }).catch(function () {});
  }

  document.addEventListener('DOMContentLoaded', function () {
    setHeaderDate();
    wireNav();
    setInterval(conferirHorario, 5 * 60 * 1000);

    // Carrega o cache local imediatamente (não espera rede) e inicializa a UI;
    // quando o servidor responder, os dados são atualizados e as telas recalculadas.
    Cockpit.DashboardGeral.init();
    Cockpit.DashboardAdmin.init();
    Cockpit.DashboardIndividual.init();
    Cockpit.Agenda.init();
    aplicarRestricaoDeAcessoIndividual();
    Cockpit.DashboardIndividual.render();
    Cockpit.Agenda.iniciarSeVendedor();

    carregarDadosDoServidor().then(function () {
      // Refaz a checagem de acesso: num aparelho novo, o cadastro de vendedores só
      // chega depois desse fetch — sem isso, a restrição nunca "ligaria" na primeira vez.
      aplicarRestricaoDeAcessoIndividual();
      Cockpit.DashboardGeral.populateFiltros();
      Cockpit.DashboardGeral.render();
      Cockpit.DashboardAdmin.renderTabelaMetas();
      Cockpit.DashboardAdmin.renderTabelaVendedores();
      Cockpit.DashboardAdmin.renderHistorico();
      Cockpit.DashboardAdmin.refreshMetasForm();
      Cockpit.DashboardAdmin.renderHistMetas();
      Cockpit.DashboardIndividual.render();
      // Num aparelho novo, só agora dá pra saber se o login é de vendedor.
      Cockpit.Agenda.iniciarSeVendedor();
    });
  });
})();
