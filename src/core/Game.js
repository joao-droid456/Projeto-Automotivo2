import { Engine } from './Engine.js';
import { InteractionSystem } from '../systems/InteractionSystem.js';
import { ProgressSystem } from '../systems/ProgressSystem.js';
import { AudioSystem } from '../systems/AudioSystem.js';
import { AppUI } from '../ui/AppUI.js';
import { EquipmentPanel } from '../ui/EquipmentPanel.js';
import { bindTouchControls } from '../ui/TouchControls.js';
import { loadJSON } from '../systems/DataLoader.js';
import { OilChangeSession } from '../systems/OilChangeSession.js';
import { MaintenanceStation } from '../objects/MaintenanceStation.js';
import { collectInspectableVehicles } from '../vehicles/InspectableVehicles.js';
import { VehicleSelection } from '../systems/VehicleSelection.js';
import { InspectionSession } from '../systems/InspectionSession.js';
import { InspectionPanel } from '../ui/InspectionPanel.js';
import { BenchEngine } from '../objects/BenchEngine.js';
import { BenchEngineSession } from '../systems/BenchEngineSession.js';
import { openPhoneLink } from '../vr/PhoneLink.js';
import { CarRepairTool } from '../systems/CarRepairTool.js';
import { GRAPHICS_PRESETS, graphicsPreset } from '../graphics/QualityPresets.js';
import { isGameplayKeyEvent } from '../utils/KeyboardInput.js';
import { openViewerAlignment, openViewerSettings } from '../vr/ViewerSettings.js';
import '../ui/oil-change.css';
import '../ui/inspection.css';
import '../ui/driving.css';

const FOOT_HINT = 'W A S D · mover   Mouse · olhar   E · interagir   ESC · pausar';
const DRIVE_HINT = 'W/S · acelerar   A/D · virar   ESPAÇO · freio de mão   E · sair do carro';

export function createGame(root) {
  const abort = new AbortController();
  let disposed = false,
    started = false,
    resourcesDisposed = false;
  let config, equipment, activities, assemblyDefinition;

  const ui = new AppUI(root);
  const progress = new ProgressSystem();
  const audio = new AudioSystem();

  let engine,
    interaction,
    panel,
    oilChange,
    inspection,
    benchEngine,
    repairTool,
    vehicleSelection,
    state = 'loading',
    mode = 'free',
    returnState = 'home',
    guideStep = 0;

  let resetTouch = () => {};
  let vrExitPromise = null;
  let vrBusy = false;
  let closePhoneLink;
  let closeViewerSettings;
  let alignmentOffered = false;
  let alignmentRequested = false;
  let suppressVRPause = false;

  const setHint = text => {
    const hint = root.querySelector('.desktop-hint');
    if (hint) hint.textContent = text;
  };

  function exitVR() {
    const vr = engine?.vr;

    if (!vr || (!vr.active && !vr.entered && !vr.session)) {
      return Promise.resolve();
    }

    if (!vrExitPromise) {
      vrExitPromise = vr.exit().finally(() => {
        vrExitPromise = null;
      });
    }

    return vrExitPromise;
  }

  function exitVRForUI() {
    const vr = engine?.vr;

    if (!vr || (!vr.active && !vr.entered && !vr.session)) {
      return null;
    }

    suppressVRPause = true;

    return exitVR().finally(() => {
      suppressVRPause = false;
    });
  }

  async function enterVR(viewMode = 'phone') {
    if (!engine || state !== 'playing' || vrBusy) return;

    vrBusy = true;
    engine.controls.stop();
    engine.vrMovement.reset();
    engine.onVRInteract = () => openEquipment();

    engine.onVRExit = () => {
      closePhoneLink?.();
      closeViewerSettings?.();
      ui.$('vr-notice').hidden = true;
      document.body.classList.remove('vr-active');
      ui.$('phone-view-controls').hidden = true;

      if (state === 'playing' && !suppressVRPause) {
        pause();
      }
    };

    try {
      const entered = await engine.vr.enter(viewMode);

      if (!entered) return;

      if (state !== 'playing') {
        await exitVR();
        return;
      }

      document.body.classList.add('vr-active');
      ui.$('phone-view-controls').hidden = false;
      updatePhoneVRControls();
    } catch (error) {
      ui.toast(error.message || 'Não foi possível iniciar o VR.');

      if (state === 'playing') {
        engine.controls.start();
      }
    } finally {
      vrBusy = false;
    }
  }

  function updatePhoneVRControls() {
    const split = engine.vr.mode === 'cardboard';
    const button = ui.$('phone-vr');
    const label = split ? 'Voltar a olhar ao mover' : 'Ativar VR com tela dividida';
    button.textContent = split ? 'Voltar' : 'VR';
    button.setAttribute('aria-pressed', String(split));
    button.setAttribute('aria-label', label);
    button.title = label;
    button.disabled = !engine.vr.support?.canUseCardboard;
    ui.$('share-phone').hidden = split;
    ui.$('phone-viewer-settings').hidden = !split;
    ui.$('phone-align').hidden = !split;
    const swap = ui.$('phone-swap-eyes');
    swap.hidden = !split;
    swap.setAttribute('aria-pressed', String(engine.vr.stereo.eyesSwapped));
    swap.title = engine.vr.stereo.eyesSwapped ? 'Restaurar ordem dos olhos' : 'Inverter imagens dos olhos';
    swap.setAttribute('aria-label', swap.title);
    if (split && (alignmentRequested || (!alignmentOffered && !engine.vr.hasViewerProfile))) alignViewer();
  }

  function alignViewer() {
    if (engine.vr.mode !== 'cardboard' || closeViewerSettings) return;
    alignmentOffered = true;
    alignmentRequested = false;
    closeViewerSettings = openViewerAlignment(engine.vr, () => {
      closeViewerSettings = undefined;
    });
  }

  const modeNames = {
    free: 'EXPLORAÇÃO LIVRE',
    guided: 'VISITA GUIADA',
    mission: 'MISSÃO · CONHECER A BANCADA',
  };

  window.addEventListener('pagehide', dispose, {
    signal: abort.signal,
  });

  function refreshProgress() {
    ui.updateProgress(progress);

    if (!progress.available) {
      ui.toast('Armazenamento local indisponível. O progresso será mantido apenas nesta sessão.');
    }

    updateObjective();
  }

  function updateObjective() {
    const objective = ui.$('objective');

    ui.$('mode-label').textContent = engine?.driving?.active ? 'PISTA DE TESTES' : modeNames[mode];

    objective.classList.toggle('hidden', mode === 'free');

    const visited = progress.data.visited.includes('bancada-demo');
    const done = Boolean(progress.data.completed['preparar-bancada']);

    if (mode === 'guided') {
      objective.textContent =
        guideStep === 0
          ? '01 / 03 · Caminhe até a bancada com morsa no setor de motores, à frente e à direita.'
          : guideStep === 1
            ? '02 / 03 · Conheça os componentes e os cuidados. Abra a aba Atividade.'
            : '03 / 03 · Visita concluída. Continue explorando ou repita a atividade.';
    }

    if (mode === 'mission') {
      objective.textContent = `Conhecer o posto · ${Number(visited) + Number(done)}/2\n${!visited ? 'Encontre e abra o painel da bancada didática.' : !done ? 'Conclua as duas perguntas da aba Atividade.' : 'Missão concluída. Consulte seu resultado no painel.'}`;
    }
  }

  function setState(next) {
    state = next;

    ui.show('home', next === 'home');
    ui.show('hud', next === 'playing');

    document.body.classList.toggle('at-home', next === 'home');

    if (next !== 'playing') {
      exitVR();
      engine?.controls.stop();
      engine?.driving?.releaseInputs();
      resetTouch();
      ui.show('interact', false);

      if (next === 'home') {
        engine?.driving?.cancel();
        setHint(FOOT_HINT);
      }
    }
  }

  function home() {
    const exiting = exitVRForUI();

    if (exiting) return exiting.then(home);

    panel?.close();
    ui.closeModal();
    setState('home');

    const view = config.reconstruction.comparisonViews[0];

    engine.camera.position.fromArray(view.position);
    engine.camera.lookAt(...view.target);

    refreshProgress();
    ui.$('enter').focus();
  }

  function enter(selectedMode = mode) {
    const exiting = exitVRForUI();

    if (exiting) {
      return exiting.then(() => enter(selectedMode));
    }

    mode = selectedMode;
    guideStep = 0;

    panel.close();
    ui.closeModal();
    engine.driving?.cancel();
    engine.controls.reset();

    setHint(FOOT_HINT);
    ui.$('objective').textContent = '';

    updateObjective();
    setState('playing');
    engine.controls.start();
  }

  function resume() {
    const exiting = exitVRForUI();

    if (exiting) return exiting.then(resume);

    ui.closeModal();
    panel.close();

    setState('playing');
    engine.controls.start();
  }

  function pause(message) {
    if (!engine || state !== 'playing') return;

    setState('paused');
    showPause(message);
  }

  function showPause(message) {
    ui.modal(
      'Uma pausa na oficina',
      `<p>${message || 'Seu ponto no ambiente foi mantido.'}</p><div class="button-stack"><button id="resume" class="primary">Retomar exploração →</button><button id="pause-settings">Configurações</button><button id="reset-position">Voltar ao ponto inicial</button><button id="back-home">Tela inicial</button></div>`,
    );

    ui.bind('resume', resume);
    ui.bind('pause-settings', () => showSettings('paused'));

    ui.bind('reset-position', () => {
      const reset = () => {
        engine.driving?.cancel();
        setHint(FOOT_HINT);
        ui.$('mode-label').textContent = modeNames[mode];
        engine.controls.reset();
        resume();
      };

      const exiting = exitVRForUI();

      if (exiting) {
        exiting.then(reset);
      } else {
        reset();
      }
    });

    ui.bind('back-home', home);
  }

  function showHelp(origin = state) {
    if (origin === 'playing') {
      setState('paused');
    }

    returnState = origin === 'home' ? 'home' : 'paused';
    state = 'help';

    ui.modal(
      'Como explorar',
      `<p>Conheça o espaço e aproxime-se da bancada didática à esquerda da entrada. Olhe para ela até aparecer a indicação de interação.</p><dl class="controls-list"><div><dt>W A S D / setas</dt><dd>Caminhar</dd></div><div><dt>Mouse</dt><dd>Olhar ao redor</dd></div><div><dt>E</dt><dd>Conhecer o equipamento em foco</dd></div><div><dt>Shift</dt><dd>Caminhar um pouco mais rápido</dd></div><div><dt>ESC</dt><dd>Pausar e liberar o cursor</dd></div></dl><p class="note">No celular: joystick à esquerda, arraste à direita para olhar e toque na indicação do equipamento para interagir. Use o botão Ⅱ para pausar.</p><p class="note">No modo celular, mova o aparelho para olhar e toque na cena para interagir. Use os botões no canto para centralizar a visão ou sair. Painéis e atividades abrem na visão normal.</p><button id="help-close" class="primary">Entendi</button>`,
    );

    ui.bind('help-close', () => {
      state = returnState;

      if (state === 'home') {
        home();
      } else {
        showPause();
      }
    });
  }

  function showSettings(origin = state) {
    returnState = origin === 'home' ? 'home' : 'paused';
    state = 'settings';

    const s = progress.data.settings;
    const qualityOptions = Object.values(GRAPHICS_PRESETS)
      .map(({ id, label }) => `<option value="${id}">${label}</option>`)
      .join('');

    ui.modal(
      'Sua experiência',
      `<div class="setting-row"><div><label for="quality">Qualidade gráfica</label><small id="quality-description"></small></div><select id="quality" aria-describedby="quality-description">${qualityOptions}</select></div><div class="setting-row"><label for="sensitivity">Sensibilidade do olhar</label><input id="sensitivity" type="range" min="0.4" max="2" step="0.1" value="${s.sensitivity}"></div><div class="setting-row"><label for="audio">Feedback sonoro<small>Discreto e opcional</small></label><input id="audio" type="checkbox" ${s.audio ? 'checked' : ''}></div><div class="button-stack"><button id="save-settings" class="primary">Aplicar configurações</button><button id="reset-progress">Reiniciar progresso educativo</button><button id="settings-close">Voltar</button></div><p class="muted">O progresso é local a este navegador. Nenhum dado de aluno é solicitado.</p>`,
    );

    const quality = ui.$('quality');
    quality.value = s.quality;
    const refreshQualityDescription = () => {
      ui.$('quality-description').textContent = graphicsPreset(quality.value).description;
    };
    quality.onchange = refreshQualityDescription;
    refreshQualityDescription();

    ui.bind('save-settings', () => {
      progress.settings({
        quality: quality.value,
        sensitivity: Number(ui.$('sensitivity').value),
        audio: ui.$('audio').checked,
      });

      engine.applySettings(progress.data.settings);
      audio.enabled = progress.data.settings.audio;
      audio.play();

      ui.toast('Configurações aplicadas.');
      refreshProgress();
    });

    ui.bind('reset-progress', () => {
      ui.modal(
        'Reiniciar progresso?',
        '<p>As visitas e os resultados salvos neste navegador serão apagados. As configurações gráficas serão mantidas.</p><div class="button-stack"><button id="confirm-reset" class="primary">Reiniciar progresso</button><button id="cancel-reset">Cancelar</button></div>',
      );

      ui.bind('confirm-reset', () => {
        progress.reset();
        guideStep = 0;
        refreshProgress();
        showSettings(returnState);
      });

      ui.bind('cancel-reset', () => showSettings(returnState));
    });

    ui.bind('settings-close', () => {
      state = returnState;

      if (state === 'home') {
        home();
      } else {
        showPause();
      }
    });
  }

  function showActivities() {
    state = 'activities';

    ui.modal(
      'Escolha seu percurso',
      `<p>Escolha uma prática para começar.</p><div class="mode-cards"><button id="start-oil-tour"><span>MANUTENÇÃO NO ELEVADOR</span><strong>Troca de óleo</strong><small>Eleve o carro no posto azul, aproxime-se do cárter e inicie a manutenção.</small></button><button id="start-practice"><span>OFICINA PRÁTICA · 8 PRÁTICAS</span><strong>Mexer no carro</strong><small>A janela do carro reúne roda, filtro, bateria, luzes, palheta, lavador, velas e pneus.</small></button><button data-mode="free"><span>EXPLORAÇÃO LIVRE</span><strong>Conheça no seu ritmo</strong><small>Caminhe até o veículo à direita ou conheça a bancada à esquerda.</small></button><button data-mode="guided"><span>VISITA GUIADA</span><strong>Fundamentos da bancada</strong><small>Siga três etapas: encontre, conheça e responda.</small></button><button data-mode="mission"><span>MISSÃO EDUCATIVA</span><strong>Conhecer o posto</strong><small>Encontre a bancada e conclua uma atividade de duas questões.</small></button></div><button id="activities-close">Voltar</button>`,
    );

    ui.$('modal')
      .querySelectorAll('[data-mode]')
      .forEach(b => (b.onclick = () => enter(b.dataset.mode)));

    ui.bind('activities-close', home);
    ui.bind('start-practice', startPractice);

    ui.bind('start-oil-tour', () => {
      enter('free');

      ui.toast(
        'Vá aos elevadores azuis no fundo da oficina. Acione E para subir; depois olhe para o cárter sob o motor.',
      );
    });
  }

  async function startPractice() {
    if (!engine) return;

    if (state === 'home' || state === 'activities') {
      await enter('free');
    }

    if (state !== 'playing') return;

    const vehicle = collectInspectableVehicles(engine).find(item => item.id === 'veiculo-pratica');

    if (vehicle) chooseVehicle(vehicle);
  }

  async function chooseVehicle(vehicle) {
    if (state !== 'playing') return;

    setState('inspection');
    interaction.update(false);
    ui.closeModal();

    try {
      await inspection.open(vehicle);
    } catch (error) {
      console.error('Falha ao abrir inspeção:', error);
      ui.toast('Não foi possível inspecionar este veículo.');
      setState('paused');
      showPause();
    }
  }

  function enterCar() {
    if (state !== 'playing' || !engine?.driving) return;

    if (!engine.driving.enter()) {
      ui.toast('Aproxime-se do carro de testes para dirigir.');
      return;
    }

    interaction.update(false);
    ui.updateInteraction(null, false);
    ui.show('objective', false);
    ui.$('mode-label').textContent = 'PISTA DE TESTES';

    setHint(DRIVE_HINT);
    audio.play();
  }

  function leaveCar() {
    if (!engine?.driving?.exit()) {
      ui.toast('Sem espaço livre para sair do carro por aqui.');
      return;
    }

    ui.$('mode-label').textContent = modeNames[mode];
    updateObjective();
    setHint(FOOT_HINT);
  }

  function openCarRepair() {
    const driving = engine.driving;
    repairTool.setEquipped(false, true);
    return chooseVehicle({
      name: 'Carro de testes · reparos',
      root: driving.car.group,
      bodyRepair: {
        car: driving.car,
        complete: () => driving.repair(),
        equipWrench: () => {
          inspection.close();
          repairTool.equip();
        },
      },
    });
  }

  async function openEquipment() {
    if (state !== 'playing') return;

    if (engine.driving?.active) {
      leaveCar();
      return;
    }
    if (engine.driving?.flatWheelId && engine.driving.isNearby()) {
      const exiting = exitVRForUI();
      if (exiting) {
        await exiting;
        if (state !== 'playing') return;
        engine.driving.placePlayerNearCar();
      }
      const vehicle = engine.driving.punctureInspection();
      if (vehicle) await chooseVehicle(vehicle);
      return;
    }

    if (engine.driving?.isNearby() && (!interaction.current || engine.driving.needsRepair)) {
      if (engine.driving.needsRepair) {
        await exitVRForUI();

        if (state !== 'playing') return;

        await openCarRepair();
        return;
      }

      enterCar();
      return;
    }

    if (!interaction.current) return;

    const item = interaction.current;

    if (item.data.type === 'bench-engine') {
      await exitVRForUI();

      setState('engine-inspection');
      interaction.update(false);
      benchEngine.open(item);
      return;
    }

    if (item.data.type === 'oil-change') {
      await exitVRForUI();

      if (oilChange.open(item)) {
        panel.close();
        ui.closeModal();
        setState('oil-change');
      }

      return;
    }

    if (item.data.type === 'lift') {
      if (item.activate()) audio.play();
      return;
    }

    if (item.data.type === 'gate') {
      const action = item.activate();

      if (action) {
        audio.play();

        ui.toast(
          action === 'open'
            ? 'Volante girado. O portão está deslizando para abrir.'
            : 'Volante girado. O portão está deslizando para fechar.',
        );
      }

      return;
    }

    await exitVRForUI();

    setState('panel');
    engine.focus(item);
    item.setHighlight(true);

    panel.open(
      item,
      activities.find(a => a.id === item.data.activityId),
    );

    guideStep = Math.max(guideStep, 1);
    refreshProgress();
    audio.play();
  }

  async function boot() {
    if (disposed || started) {
      throw new Error('Esta aplicação já foi iniciada ou encerrada.');
    }

    started = true;

    try {
      [config, equipment, activities, assemblyDefinition] = await Promise.all([
        loadJSON(`${import.meta.env.BASE_URL}data/workshop.json`),
        loadJSON(`${import.meta.env.BASE_URL}data/equipment.json`),
        loadJSON(`${import.meta.env.BASE_URL}data/activities.json`),
        loadJSON(`${import.meta.env.BASE_URL}data/assembly.json`),
      ]);

      if (disposed) return;

      engine = new Engine(ui.$('viewport'), config, progress.data.settings, pause);

      engine.onVRError = message => ui.toast(message);
      engine.onVRTrackingStatus = message => {
        ui.$('vr-notice').textContent = message;
        ui.$('vr-notice').hidden = !message;
      };

      engine.vr
        .detect()
        .then(support => {
          if (!disposed) ui.setVRSupport(support);
        })
        .catch(() =>
          ui.setVRSupport({
            secureContext: false,
            canUseWebXR: false,
            canUseCardboard: false,
          }),
        );

      repairTool = new CarRepairTool(engine);
      repairTool.onMessage = message => ui.toast(message);
      repairTool.onHit = () => audio.play();

      engine.driving.onCrash = (_, kmh) => {
        audio.play();
        if (engine.driving.flatWheelLabel) {
          ui.toast(
            `${engine.driving.flatWheelLabel} furado na batida a ${kmh} km/h. Use E para sair e iniciar a troca com o macaco.`,
          );
          return;
        }

        ui.toast(`Batida a ${kmh} km/h. Pare, saia do carro (E) e interaja novamente para abrir os reparos.`);
      };

      engine.driving.onRepair = () => {
        audio.play(true);
        ui.toast('Carroceria consertada. O carro está liberado.');
      };

      engine.driving.onTireKnock = () => audio.play();

      if (engine.world.gate) {
        engine.world.gate.onOpened = () => {
          audio.play(true);
          ui.toast('Portão do pátio aberto.');
        };

        engine.world.gate.onClosed = () => {
          audio.play();
          ui.toast('Portão do pátio fechado.');
        };
      }

      if (config.vehicles?.length) {
        await engine.loadVehicles(config.vehicles);
      }

      if (disposed) return;

      audio.enabled = progress.data.settings.audio;
      resetTouch = bindTouchControls(ui, engine.controls);
      interaction = new InteractionSystem(engine);

      panel = new EquipmentPanel(
        ui,
        progress,
        audio,
        () => {
          panel.close();
          setState('paused');
          showPause();
        },
        () => {
          guideStep = 2;
          refreshProgress();
        },
      );

      for (const data of equipment) {
        await engine.registry.register(data, message => ui.toast(message));

        if (disposed) return;
      }

      for (const mechanism of engine.world.gateMechanisms) {
        engine.registry.attach(
          mechanism,
          mechanism.side === 'outside' ? engine.world.shell : engine.world.interior,
        );
      }

      const bench = engine.registry.items.get('bancada-demo');

      if (bench) {
        const top = bench.parts.get('tampo');

        const motor = new BenchEngine({
          position: [bench.data.position[0] - 0.35, 0, bench.data.position[2]],
          size: [2.8, top.position.y + top.scale.y / 2 - 0.055, 1.1],
        });

        engine.world.interior.add(motor.group);
        engine.world.benchEngine = motor;
        engine.registry.attach(motor);
      }

      benchEngine = new BenchEngineSession(
        engine,
        new InspectionPanel(root, () => benchEngine.close()),
        resume,
      );

      for (const lift of engine.world.lifts) {
        engine.registry.attach(lift);
      }

      for (const lift of engine.world.lifts) {
        engine.registry.attach(new MaintenanceStation(lift));
      }

      oilChange = new OilChangeSession(engine, ui, progress, audio, () => {
        setState('paused');
        refreshProgress();

        showPause(
          'Atividade de óleo encerrada. O exercício foi restaurado; resultados completos ficam salvos.',
        );
      });

      inspection = new InspectionSession(
        engine,
        new InspectionPanel(root, () => inspection.close()),
        () => {
          refreshProgress();
          resume();
        },
        { progress, assemblyDefinition },
      );

      vehicleSelection = new VehicleSelection(
        engine,
        [
          ...collectInspectableVehicles(engine),
          ...(engine.world.benchEngine
            ? [{ id: 'motor-bancada', root: engine.world.benchEngine.group }]
            : []),
        ],
        vehicle => {
          if (vehicle.id === 'motor-bancada') {
            setState('engine-inspection');
            interaction.update(false);
            benchEngine.open(engine.world.benchEngine);
          } else {
            chooseVehicle(vehicle);
          }
        },
        () => state === 'playing' && !engine.driving?.active && !repairTool?.equipped,
        [engine.renderer.domElement, ui.$('look-zone')],
      );

      setHint(FOOT_HINT);

      const brakeButton = ui.$('touch-brake');

      const setBrake = value => event => {
        if (event.cancelable) event.preventDefault();
        engine.driving.touchHandbrake = value;
      };

      brakeButton.addEventListener('pointerdown', setBrake(true), {
        signal: abort.signal,
      });

      for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
        brakeButton.addEventListener(type, setBrake(false), {
          signal: abort.signal,
        });
      }

      ui.bind('enter', () => enter('free'));
      const viewerSettings = () => {
        closeViewerSettings?.();
        closeViewerSettings = openViewerSettings(engine.vr, align => {
          closeViewerSettings = undefined;
          if (align) alignmentRequested = true;
          updatePhoneVRControls();
        });
      };
      ui.bind('viewer-settings', viewerSettings);
      ui.bind('phone-viewer-settings', viewerSettings);
      ui.bind('phone-align', alignViewer);

      for (const [id, viewMode] of [
        ['enter-vr', 'phone'],
        ['enter-cardboard', 'cardboard'],
      ]) {
        ui.bind(id, () => {
          const entering = enter('free');

          if (entering) {
            entering.then(() => enterVR(viewMode));
          } else {
            enterVR(viewMode);
          }
        });
      }

      const pairPhone = host => {
        if (closePhoneLink) {
          closePhoneLink();
          return;
        }

        try {
          closePhoneLink = openPhoneLink({
            canvas: host ? engine.renderer.domElement : undefined,
            input: host ? engine.vr.input : undefined,
            beforeCapture: host
              ? () => {
                  engine.vr.setPhoneSharing(true);
                  return () => engine.vr.setPhoneSharing(false);
                }
              : undefined,
            onRenew: host ? undefined : () => pairPhone(false),
            onClose: () => {
              closePhoneLink = undefined;
            },
          });
        } catch (error) {
          ui.toast(error.message);
        }
      };

      ui.bind('watch-phone', () => pairPhone(false));
      ui.bind('share-phone', () => pairPhone(true));
      ui.bind('phone-recenter', () => engine.vr.recenter());
      ui.bind('phone-exit', () => exitVR());
      ui.bind('phone-leave-car', () => {
        if (state === 'playing' && engine.driving.active) leaveCar();
      });
      ui.bind('phone-swap-eyes', () => {
        if (!engine.vr.active || engine.vr.mode !== 'cardboard') return;
        engine.vr.stereo.setEyesSwapped(!engine.vr.stereo.eyesSwapped);
        updatePhoneVRControls();
      });
      ui.bind('phone-vr', () => {
        const split = engine.vr.mode !== 'cardboard';
        closePhoneLink?.();
        if (engine.vr.setPhoneVR(split)) updatePhoneVRControls();
      });

      ui.bind('how', () => showHelp('home'));
      ui.bind('activities', showActivities);
      ui.bind('settings', () => showSettings('home'));
      ui.bind('practice', startPractice);
      ui.bind('pause', () => pause());
      ui.bind('help', () => showHelp('playing'));
      ui.bind('interact', openEquipment);

      ui.bind('fullscreen', async () => {
        try {
          if (document.fullscreenElement) {
            await document.exitFullscreen();
          } else if (document.documentElement.requestFullscreen) {
            await document.documentElement.requestFullscreen();
          } else {
            ui.toast('Tela cheia não está disponível neste navegador.');
          }
        } catch {
          ui.toast('O navegador não permitiu ativar tela cheia.');
        }
      });

      document.addEventListener(
        'keydown',
        e => {
          if (!isGameplayKeyEvent(e)) return;
          if (e.code === 'KeyE' && !e.repeat && state === 'playing') {
            openEquipment();
          }

          if (e.code === 'Digit2' && !e.repeat && state === 'playing') {
            repairTool?.equip();
          }

          if (e.code === 'Escape') {
            if (state === 'engine-inspection') {
              benchEngine.close();
            } else if (state === 'inspection') {
              inspection.close();
            } else if (state === 'vehicle-choice') {
              resume();
            } else if (state === 'paused' && !ui.$('modal-backdrop').classList.contains('hidden')) {
              resume();
            } else if (state === 'playing') {
              pause();
            } else if (state === 'panel') {
              panel.close();
              setState('paused');
              showPause();
            } else if (['settings', 'help'].includes(state)) {
              state = returnState;
              state === 'home' ? home() : showPause();
            } else if (state === 'activities') {
              home();
            }
          }
        },
        { signal: abort.signal },
      );

      engine.start(dt => {
        oilChange.update(dt);

        const driving = Boolean(engine.driving?.active);
        const canPlay = state === 'playing';
        ui.$('phone-leave-car').hidden = !(canPlay && driving && engine.vr.active);

        let target = interaction.update(canPlay && !driving);

        if (canPlay && !driving && engine.driving?.isNearby() && (!target || engine.driving.needsRepair)) {
          target = {
            data: { name: 'Carro de testes' },
            actionLabel: engine.driving.flatWheelId
              ? `${engine.driving.flatWheelLabel} furado · E para trocar`
              : engine.driving.needsRepair
                ? 'Oficina de reparos · E para abrir'
                : 'Dirigir na pista · E',
          };
        }

        repairTool?.update(dt, canPlay && !driving);
        ui.updateInteraction(target, canPlay && !driving);
        ui.updateDrive(engine.driving);
        ui.updateRepair(canPlay ? engine.driving?.repairStatus?.() : null);
      });

      ui.show('loading', false);
      home();
    } catch (error) {
      console.error('Falha ao iniciar a oficina:', error);

      disposeResources();

      if (disposed) return;

      ui.error(
        'Verifique se o navegador oferece WebGL 2 e aceleração gráfica. Se já estiverem ativos, recarregue a página. Detalhes técnicos no console.',
      );
    }
  }

  function disposeResources() {
    if (resourcesDisposed) return;

    resourcesDisposed = true;
    abort.abort();
    closePhoneLink?.();
    closeViewerSettings?.();

    resetTouch.dispose?.();
    vehicleSelection?.dispose();
    benchEngine?.dispose();
    inspection?.dispose();
    repairTool?.dispose();
    interaction?.update(false);
    oilChange?.dispose();
    engine?.dispose();
    audio.dispose();
    ui.dispose();
  }

  function dispose() {
    if (disposed) return;

    disposed = true;
    disposeResources();
  }

  return { start: boot, dispose };
}
