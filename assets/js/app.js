// ====================================================
//  PLAYER COMPLETO - 5.0
//  CORREÇÕES: 
//  1. Footer oculto quando monitor desativado
//  2. Contagem respeita valor das configurações
// ====================================================

if ('serviceWorker' in navigator) { navigator.serviceWorker.register('sw.js').then(r => console.log('✅ SW')).catch(e => {}); }

const player = document.getElementById('player'), btnPlayPause = document.getElementById('btnPlayPause'), btnStop = document.getElementById('btnStop');
const checkAutoPlay = document.getElementById('checkAutoPlay'), checkShowKeys = document.getElementById('checkShowKeys'), setlistSelect = document.getElementById('setlistSelect');
const choiceModal = document.getElementById('choiceModal'), musicModal = document.getElementById('musicModal'), metronomeModal = document.getElementById('metronomeModal');
const textOnlyModal = document.getElementById('textOnlyModal');

// ========== ESTADOS ==========
const PlayerState = {
    IDLE: 'idle',
    PLAYING_MUSIC: 'playing_music',
    PLAYING_METRONOME: 'playing_metronome',
    PLAYING_TEXT: 'playing_text'
};

let currentState = PlayerState.IDLE;
let currentPlayingId = null;
let transitionLock = false;

let trackList = [], currentLoadedTrackId = null, currentButton = null, isEditMode = false;
let editingTrackId = null, waitingForKeyId = null, globalKeys = { stop: null, playpause: null }, setlists = [], currentSetlistId = null;
let musicContinueMode = 'stop';
let audioContext = null, clickBuffer = null, bellBuffer = null, selectedChannel = 'left', selectedMetronomeSound = 'click', selectedCowbellPitch = 50;
let previewAudioContext = null, isMetronomePlaying = false, currentBPM = 120;
let metronomeRAFId = null;
let activeBlobUrls = new Set(), memoryStats = { totalUrlsCreated: 0, totalUrlsRevoked: 0, lastCleanup: null };
let audioUnlocked = false, isTransitioning = false;
let endedHandled = false;

// ====================================================
//  SHOW TIMER
// ====================================================
let showTimer = {
    duration: 90 * 60,
    elapsed: 0,
    isRunning: false,
    isPaused: false,
    startTime: null,
    timerInterval: null,
    warningLevel: null,
    showStarted: false,
    showEnded: false
};

// ====================================================
//  LOG DE EXECUÇÃO
// ====================================================
let logEntries = [];
const MAX_LOG = 200;

function addLog(action, details = '') {
    const now = new Date();
    const hora = now.toLocaleTimeString('pt-BR');
    const entry = { hora, action, details, timestamp: now.getTime() };
    logEntries.unshift(entry);
    if (logEntries.length > MAX_LOG) logEntries.pop();
    try {
        localStorage.setItem('show_log', JSON.stringify(logEntries));
    } catch (e) {}
}

function loadLog() {
    try {
        const saved = localStorage.getItem('show_log');
        if (saved) {
            logEntries = JSON.parse(saved);
        }
    } catch (e) {}
}

// ====================================================
//  SHOW TIMER - FUNÇÕES
// ====================================================
function updateFooterTimerDisplay() {
    const el = document.getElementById('footerTimerDisplay');
    let displayTime = 0;
    if (showTimer.duration > 0) {
        displayTime = Math.max(0, showTimer.duration - showTimer.elapsed);
    } else {
        displayTime = showTimer.elapsed;
    }
    const hours = Math.floor(displayTime / 3600);
    const mins = Math.floor((displayTime % 3600) / 60);
    const secs = Math.floor(displayTime % 60);
    el.textContent = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    
    el.className = 'display';
    if (showTimer.isRunning && !showTimer.isPaused) {
        el.classList.add('running');
    } else if (showTimer.isPaused) {
        el.classList.add('paused');
    } else {
        el.classList.add('stopped');
    }
}

function updateFooterButtons(state) {
    const btnStart = document.getElementById('footerBtnStart');
    const btnPause = document.getElementById('footerBtnPause');
    const btnStop = document.getElementById('footerBtnStop');
    
    if (state === 'running') {
        btnStart.style.display = 'none';
        btnPause.style.display = 'inline-block';
        btnStop.style.display = 'inline-block';
    } else if (state === 'paused') {
        btnStart.style.display = 'inline-block';
        btnStart.textContent = '▶';
        btnPause.style.display = 'none';
        btnStop.style.display = 'inline-block';
    } else {
        btnStart.style.display = 'inline-block';
        btnStart.textContent = '▶';
        btnPause.style.display = 'none';
        btnStop.style.display = 'none';
    }
}

function footerTimerStart() {
    if (showTimer.isRunning && !showTimer.isPaused) return;
    
    if (showTimer.isPaused) {
        showTimer.isPaused = false;
        showTimer.isRunning = true;
        showTimer.startTime = Date.now() - showTimer.elapsed * 1000;
        updateFooterButtons('running');
        startTimerInterval();
        addLog('▶️ Show continuou', `Tempo: ${formatTimeDisplay(showTimer.elapsed)}`);
        enviarDadosAoMonitor();
        return;
    }
    
    showTimer.elapsed = 0;
    showTimer.isRunning = true;
    showTimer.isPaused = false;
    showTimer.startTime = Date.now();
    showTimer.showStarted = true;
    updateFooterButtons('running');
    startTimerInterval();
    addLog('▶️ Show iniciado', `Duração: ${Math.floor(showTimer.duration/60)}min`);
    enviarDadosAoMonitor();
    enviarComandoMonitor('start');
}

function footerTimerPause() {
    if (!showTimer.isRunning || showTimer.isPaused) return;
    showTimer.isPaused = true;
    showTimer.pausedAt = Date.now();
    clearInterval(showTimer.timerInterval);
    showTimer.timerInterval = null;
    updateFooterButtons('paused');
    addLog('⏸️ Show pausado', `Tempo: ${formatTimeDisplay(showTimer.elapsed)}`);
    enviarDadosAoMonitor();
}

function footerTimerStop() {
    clearInterval(showTimer.timerInterval);
    showTimer.timerInterval = null;
    showTimer.isRunning = false;
    showTimer.isPaused = false;
    const elapsed = showTimer.elapsed;
    showTimer.elapsed = 0;
    updateFooterButtons('stopped');
    updateFooterTimerDisplay();
    addLog('⏹️ Show parado', `Duração: ${formatTimeDisplay(elapsed)}`);
    enviarDadosAoMonitor();
}

function formatTimeDisplay(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function startTimerInterval() {
    if (showTimer.timerInterval) clearInterval(showTimer.timerInterval);
    showTimer.timerInterval = setInterval(() => {
        if (showTimer.isRunning && !showTimer.isPaused) {
            showTimer.elapsed = (Date.now() - showTimer.startTime) / 1000;
            updateFooterTimerDisplay();
            checkTimerEnd();
            enviarDadosAoMonitor();
        }
    }, 200);
}

function checkTimerEnd() {
    if (showTimer.duration > 0 && showTimer.elapsed >= showTimer.duration) {
        showTimer.isRunning = false;
        showTimer.isPaused = false;
        clearInterval(showTimer.timerInterval);
        showTimer.timerInterval = null;
        showTimer.showEnded = true;
        updateFooterButtons('stopped');
        updateFooterTimerDisplay();
        addLog('⏹️ Show finalizado', 'Tempo esgotado');
        enviarDadosAoMonitor();
        const mensagem = localStorage.getItem('show_end_message') || 'Obrigado a todos pelo SHOW!';
        enviarComandoMonitor('end', mensagem);
        salvarRelatorioShow();
    }
}

function enviarComandoMonitor(acao, mensagem = '') {
    if (!broadcastChannel) return;
    try {
        broadcastChannel.postMessage({
            type: 'show-control',
            data: { 
                action: acao,
                message: mensagem
            }
        });
    } catch (e) {}
}

function salvarRelatorioShow() {
    const relatorio = {
        data: new Date().toISOString(),
        duracao: formatTimeDisplay(showTimer.elapsed),
        musicas_executadas: trackList.filter(t => t.executado).length || 0,
        total_musicas: trackList.length,
        log: logEntries.slice(0, 50),
        timestamp: Date.now()
    };
    try {
        localStorage.setItem('show_relatorio', JSON.stringify(relatorio));
        console.log('📋 Relatório do show salvo!');
    } catch (e) {}
}

// ====================================================
//  MONITOR - SEMPRE ABRE EM NOVA ABA
// ====================================================
let monitorEnabled = false;
let monitorWindow = null;
let broadcastChannel = null;

function toggleMonitor() {
    const enabled = document.getElementById('chkMonitorEnabled').checked;
    monitorEnabled = enabled;
    document.getElementById('monitorConfigArea').style.display = enabled ? 'block' : 'none';
    localStorage.setItem('monitor_enabled', enabled ? 'true' : 'false');
    
    // CORREÇÃO: Mostra/oculta o footer baseado no estado do monitor
    const footer = document.getElementById('footer');
    if (enabled) {
        footer.classList.remove('hidden');
        addLog('📺 Monitor ativado', '');
        // Salva o tempo de contagem
        const countdown = document.getElementById('monitorCountdown').value;
        localStorage.setItem('monitor_show_countdown', countdown);
        abrirMonitor();
    } else {
        footer.classList.add('hidden');
        addLog('📺 Monitor desativado', '');
        if (monitorWindow && !monitorWindow.closed) {
            monitorWindow.close();
        }
    }
    updateMonitorStatus();
}

function loadMonitorConfig() {
    const saved = localStorage.getItem('monitor_enabled');
    const footer = document.getElementById('footer');
    
    // CORREÇÃO: Carrega o valor da contagem do localStorage
    const savedCountdown = localStorage.getItem('monitor_show_countdown');
    if (savedCountdown) {
        document.getElementById('monitorCountdown').value = savedCountdown;
    }
    
    if (saved === 'true') {
        document.getElementById('chkMonitorEnabled').checked = true;
        document.getElementById('monitorConfigArea').style.display = 'block';
        monitorEnabled = true;
        footer.classList.remove('hidden');
        setTimeout(abrirMonitor, 500);
    } else {
        footer.classList.add('hidden');
    }
}

function abrirMonitor() {
    if (!monitorEnabled) return;
    
    const monitorType = document.getElementById('monitorType').value;
    const screenType = document.getElementById('monitorScreen').value;
    
    const url = `monitor.html?type=${monitorType}`;
    
    let features = 'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no,scrollbars=no,resizable=yes';
    
    if (screenType === 'second') {
        features += ',left=1920,top=0';
    } else if (screenType === 'fullscreen') {
        features += ',left=0,top=0';
    }
    
    const w = window.open(url, 'LiveShowMonitor', features);
    
    if (w) {
        monitorWindow = w;
        if (screenType === 'fullscreen') {
            setTimeout(() => {
                try {
                    w.moveTo(0, 0);
                    w.resizeTo(screen.width, screen.height);
                } catch(e) {}
            }, 500);
        }
        addLog('📺 Monitor aberto', `Tipo: ${monitorType}, Tela: ${screenType}`);
    } else {
        const fallback = window.open(url, '_blank');
        if (fallback) {
            monitorWindow = fallback;
            addLog('📺 Monitor aberto (fallback)', `Tipo: ${monitorType}`);
        } else {
            alert('⚠️ Permita popups para abrir o Monitor ou abra manualmente: monitor.html');
        }
    }
}

function updateMonitorStatus() {
    const dot = document.getElementById('footerMonitorDot');
    const text = document.getElementById('footerMonitorText');
    if (monitorEnabled) {
        dot.className = 'dot on';
        text.textContent = 'Monitor: ativo';
    } else {
        dot.className = 'dot off';
        text.textContent = 'Monitor: desativado';
    }
}

// ====================================================
//  BROADCASTCHANNEL - COM RESPOSTA AO COMANDO PLAY
// ====================================================
function initBroadcastChannel() {
    try {
        broadcastChannel = new BroadcastChannel('live-show-channel');
        
        broadcastChannel.onmessage = function(event) {
            const data = event.data;
            
            if (data.type === 'show-data') {
                return;
            }
            
            if (data.type === 'monitor-register') {
                console.log('📺 Monitor conectado!');
                updateMonitorStatus();
                setTimeout(enviarDadosAoMonitor, 100);
                return;
            }
            
            if (data.type === 'ping') {
                broadcastChannel.postMessage({ type: 'pong' });
                return;
            }
            
            if (data.type === 'player-control') {
                if (data.data.action === 'play') {
                    console.log('🎯 Comando PLAY recebido do Monitor!');
                    
                    if (currentState === PlayerState.PLAYING_MUSIC && player.paused) {
                        player.play().catch(e => console.warn('Play falhou:', e));
                        if (currentButton) {
                            currentButton.classList.remove('paused');
                            currentButton.classList.add('playing');
                        }
                        setMainButtonState('playing');
                        addLog('▶️ Play iniciado pelo Monitor', '');
                        return;
                    }
                    
                    if (currentState === PlayerState.PLAYING_MUSIC && !player.paused) {
                        console.log('⏩ Já está tocando');
                        return;
                    }
                    
                    if (trackList.length > 0 && currentState === PlayerState.IDLE) {
                        const firstTrack = trackList.find(t => !t.isMetronome && !t.isTextOnly);
                        if (firstTrack) {
                            const firstBtn = document.querySelector(`.btn-track[data-id="${firstTrack.id}"]`);
                            if (firstBtn) {
                                selectOrPlayTrack(firstTrack, firstBtn);
                                addLog('▶️ Play iniciado pelo Monitor', 'Primeira música');
                            }
                        } else {
                            const anyTrack = trackList[0];
                            if (anyTrack) {
                                const anyBtn = document.querySelector(`.btn-track[data-id="${anyTrack.id}"]`);
                                if (anyBtn) {
                                    selectOrPlayTrack(anyTrack, anyBtn);
                                    addLog('▶️ Play iniciado pelo Monitor', anyTrack.name);
                                }
                            }
                        }
                    }
                }
                return;
            }
        };
        
        broadcastChannel.postMessage({ type: 'player-register' });
        console.log('📡 Player registrado no BroadcastChannel');
        
    } catch (error) {
        console.warn('BroadcastChannel não disponível:', error);
    }
}

// ====================================================
//  ENVIAR DADOS AO MONITOR
// ====================================================
function enviarDadosAoMonitor() {
    if (!broadcastChannel) return;
    
    const song = trackList.find(t => t.id === currentPlayingId);
    
    if (!song) {
        broadcastChannel.postMessage({
            type: 'show-data',
            data: {
                music: {
                    name: 'Parado',
                    artist: '',
                    currentTempo: 0,
                    totalTempos: 0,
                    tempos: [],
                    tempoText: '',
                    musicProgress: 0,
                    timeRemaining: 0,
                    totalDuration: 0,
                    monitorText: '',
                    monitorMode: 'static',
                    slideTexts: [],
                    currentSlideIndex: 0,
                    isMetronome: false,
                    isTextOnly: false,
                    bpm: 0
                },
                show: {
                    totalDuration: showTimer.duration,
                    elapsed: showTimer.elapsed,
                    remaining: Math.max(0, showTimer.duration - showTimer.elapsed),
                    warningLevel: showTimer.warningLevel,
                    status: showTimer.isRunning ? (showTimer.isPaused ? 'paused' : 'running') : 'stopped'
                },
                status: {
                    isPlaying: false,
                    currentSongIndex: 0,
                    totalSongs: trackList.length || 0
                }
            }
        });
        return;
    }
    
    let currentTime = 0;
    let totalDuration = song.duration || 0;
    let isPlaying = false;
    
    if (!song.isMetronome && !song.isTextOnly) {
        if (player && player.src) {
            currentTime = player.currentTime || 0;
            if (!player.paused && player.src) {
                isPlaying = true;
            }
        }
    } else if (song.isMetronome) {
        isPlaying = isMetronomePlaying;
    } else if (song.isTextOnly) {
        isPlaying = (currentState === PlayerState.PLAYING_TEXT);
    }
    
    let timeRemaining = Math.max(0, totalDuration - currentTime);
    let musicProgress = totalDuration > 0 ? currentTime / totalDuration : 0;
    
    if (song.isMetronome || song.isTextOnly) {
        musicProgress = 0;
        timeRemaining = 0;
    }
    
    let currentTempoIndex = 0;
    if (song.tempos && song.tempos.length > 0 && !song.isMetronome && !song.isTextOnly) {
        let accumulated = 0;
        for (let i = 0; i < song.tempos.length; i++) {
            accumulated += song.tempos[i].duration || 0;
            if (currentTime < accumulated) {
                currentTempoIndex = i;
                break;
            }
            currentTempoIndex = i;
        }
    }
    
    let tempoText = '';
    if (song.tempos && song.tempos[currentTempoIndex]) {
        tempoText = song.tempos[currentTempoIndex].text || '';
    }
    
    const data = {
        type: 'show-data',
        data: {
            music: {
                id: song.id,
                name: song.name || 'Sem nome',
                artist: song.artist || '',
                currentTempo: currentTempoIndex + 1,
                totalTempos: song.tempos ? song.tempos.length : 0,
                tempos: song.tempos || [],
                tempoText: tempoText,
                musicProgress: musicProgress,
                timeRemaining: timeRemaining,
                totalDuration: totalDuration,
                monitorText: song.monitorText || '',
                monitorMode: song.monitorMode || 'static',
                slideTexts: song.slideTexts || [],
                currentSlideIndex: currentTempoIndex || 0,
                isMetronome: song.isMetronome || false,
                isTextOnly: song.isTextOnly || false,
                bpm: song.bpm || 0,
                channel: song.channel || 'left',
                showControlRole: song.showControlRole || 'none',
                showDuration: song.showDuration || 90,
                showEndMessage: song.showEndMessage || 'Obrigado a todos pelo SHOW!'
            },
            show: {
                totalDuration: showTimer.duration,
                elapsed: showTimer.elapsed,
                remaining: Math.max(0, showTimer.duration - showTimer.elapsed),
                warningLevel: showTimer.warningLevel,
                status: showTimer.isRunning ? (showTimer.isPaused ? 'paused' : 'running') : 'stopped'
            },
            status: {
                isPlaying: isPlaying,
                currentSongIndex: trackList.indexOf(song),
                totalSongs: trackList.length || 0
            }
        }
    };
    
    try {
        broadcastChannel.postMessage(data);
    } catch (error) {
        console.error('Erro ao enviar dados:', error);
    }
}

// ====================================================
//  FUNÇÕES DO PLAYER
// ====================================================
function seekAudio(val) { if (!player.src || !player.duration || isNaN(player.duration)) return; player.currentTime = (val / 1000) * player.duration; }
function toggleProgressBar() {
    const pb = document.getElementById('progressBar');
    const checked = document.getElementById('chkProgressSettings').checked;
    pb.style.display = checked ? 'block' : 'none';
    localStorage.setItem('showProgressBar', checked);
}
function cycleLanguage() {
    const langs = ['pt-BR', 'en-US', 'es-ES', 'fr-FR'];
    const labels = ['PT', 'EN', 'ES', 'FR'];
    const cur = currentLanguage || 'pt-BR';
    let idx = langs.indexOf(cur);
    idx = (idx + 1) % langs.length;
    changeLanguage(langs[idx]);
    document.getElementById('btnLangTop').innerText = labels[idx];
}
function saveSettings() {
    localStorage.setItem('autoPlay', document.getElementById('chkAutoSettings').checked);
    localStorage.setItem('showKeys', document.getElementById('chkKeysSettings').checked);
}
function loadSettings() {
    const autoPlay = localStorage.getItem('autoPlay') === 'true';
    const showKeys = localStorage.getItem('showKeys') !== 'false';
    const showProgress = localStorage.getItem('showProgressBar') !== 'false';
    document.getElementById('chkAutoSettings').checked = autoPlay;
    document.getElementById('checkAutoPlay').checked = autoPlay;
    document.getElementById('chkKeysSettings').checked = showKeys;
    document.getElementById('checkShowKeys').checked = showKeys;
    document.getElementById('chkProgressSettings').checked = showProgress;
    document.getElementById('progressBar').style.display = showProgress ? 'block' : 'none';
}
function syncSettingsFromBar() {
    document.getElementById('chkAutoSettings').checked = checkAutoPlay.checked;
    document.getElementById('chkKeysSettings').checked = checkShowKeys.checked;
    saveSettings();
}
function syncSettingsToModal() {
    document.getElementById('chkAutoSettings').checked = checkAutoPlay.checked;
    document.getElementById('chkKeysSettings').checked = checkShowKeys.checked;
}

let tapTimes = [], tapTimer = null;
const TAP_RESET_DELAY = 2000, TAP_MAX_SAMPLES = 8;
document.getElementById('tapTempoBtn').addEventListener('click', function() {
    const now = Date.now(), btn = this; btn.classList.add('tap-flash'); setTimeout(() => btn.classList.remove('tap-flash'), 150);
    if (tapTimes.length > 0 && (now - tapTimes[tapTimes.length - 1]) > TAP_RESET_DELAY) tapTimes = [];
    tapTimes.push(now); if (tapTimes.length > TAP_MAX_SAMPLES) tapTimes.shift();
    if (tapTimer) clearTimeout(tapTimer);
    tapTimer = setTimeout(() => { tapTimes = []; document.getElementById('tapCount').innerText = '0'; document.getElementById('tapAvg').innerText = '--'; }, TAP_RESET_DELAY);
    document.getElementById('tapCount').innerText = tapTimes.length;
    if (tapTimes.length >= 2) { let total = 0; for (let i = 1; i < tapTimes.length; i++) total += tapTimes[i] - tapTimes[i - 1]; const bpm = Math.round(60000 / (total / (tapTimes.length - 1))), clamped = Math.min(240, Math.max(40, bpm)); document.getElementById('metroBPM').value = clamped; document.getElementById('tapAvg').innerText = clamped; updateMetronomeNamePreview(); }
});
function changeBPM(delta) { const input = document.getElementById('metroBPM'); let bpm = parseInt(input.value) + delta; bpm = Math.min(240, Math.max(40, bpm)); input.value = bpm; updateMetronomeNamePreview(); }

const translations = {
    'pt-BR': { 'new-setlist': '+ Nova Setlist', 'del-setlist': '- Excluir', 'auto-play': 'Auto-play', 'show-keys': 'Mostrar Teclas', 'add-button': '+ Adicionar', 'edit-mode': 'Modo Edição', 'exit-edit-mode': 'Sair do Modo Edição', 'menu-setlist': 'Setlist', 'menu-controls': 'Controles', 'menu-actions': 'Ações', 'menu-app': 'App', 'settings-btn': '⚙️ Configurações', 'install-app-btn': '📱 Instalar App', 'stopped': 'Parado', 'current-time': 'Tempo Atual', 'total-time': 'Total', 'remaining-time': 'Restante', 'exit-edit-btn': '✕ Sair da Edição', 'stop-btn': 'PARAR', 'play-pause-btn': 'TOCAR', 'pause-btn': 'PAUSAR', 'map-key': 'Mapear Tecla', 'settings-title': '⚙️ Configurações', 'language': '🌐 Idioma:', 'donate-btn': '❤️ Doação', 'about-btn': 'ℹ️ Sobre', 'close-btn': 'Fechar', 'about-title': 'ℹ️ Sobre o LIVE SHOW', 'about-description': 'O LIVE SHOW é um aplicativo web profissional desenvolvido para músicos, bandas e produtores de shows ao vivo.', 'about-features': 'Recursos principais: Reprodução de múltiplas faixas, metrônomo com BPM ajustável, mapeamento de teclas, interface multilíngue e dados salvos localmente.', 'version-label': 'Versão:', 'developed-by': 'Desenvolvido por:', 'tagline': 'Sua música, nosso palco, seu show!', 'donate-title': '❤️ Apoie o LIVE SHOW', 'donate-message': '"Apoie o LIVE SHOW! Sua doação mantém este projeto gratuito e em evolução para músicos. ❤️"', 'paypal-donate': '💳 PayPal', 'pix-donate': '🔑 Pix (BR)', 'donate-thanks': 'Muito obrigado por apoiar! 🙏', 'add-music-modal': '🎵 Adicionar Música', 'edit-music-modal': '🎵 Editar Música', 'add-metronome-modal': '🥁 Adicionar Metrônomo', 'edit-metronome-modal': '🥁 Editar Metrônomo', 'add-text-modal': '📝 Adicionar Texto', 'edit-text-modal': '📝 Editar Texto', 'music-name': 'Nome:', 'text-name': 'Nome do Texto:', 'audio-file': 'Arquivo de Áudio:', 'music-volume': '🔊 Volume:', 'bpm-label': 'BPM:', 'output-channel': 'Canal de Saída:', 'left-channel': 'Esquerdo (L)', 'right-channel': 'Direito (R)', 'metronome-sound-label': '🔊 Som do Metrônomo:', 'click-sound': '🔔 Click', 'cowbell-sound': '🔗 Cowbell', 'cowbell-pitch': '🎚️ Tonalidade do Cowbell', 'cowbell-low': '🔊 Grave', 'cowbell-mid': 'Médio', 'cowbell-high': '🔔 Agudo', 'test-sound': '▶️ Testar Som', 'cancel-btn': 'Cancelar', 'save-btn': 'Salvar', 'continue-label': 'Ao finalizar:', 'continue-stop': 'Parar', 'continue-next': 'Continuar', 'choice-title': 'O que deseja adicionar?', 'music': 'Música', 'metronome': 'Metrônomo', 'text': 'Texto', 'tap-tempo': '👆 TAP TEMPO - Toque no ritmo', 'tap-count-label': 'Toques:', 'tap-avg-label': 'Média:', 'install-title': '📱 Instalar o LIVE SHOW', 'install-now': 'Instalar Agora', 'install-android-1': 'Abra no <strong>Chrome</strong>', 'install-android-2': 'Toque em <strong>⋮</strong>', 'install-android-3': 'Selecione <strong>"Instalar aplicativo"</strong>', 'install-android-4': 'Confirme <strong>"Instalar"</strong>', 'install-ios-1': 'Abra no <strong>Safari</strong>', 'install-ios-2': 'Toque em <strong>⬆️ Compartilhar</strong>', 'install-ios-3': 'Selecione <strong>"Adicionar à Tela de Início"</strong>', 'install-ios-4': 'Toque em <strong>"Adicionar"</strong>', 'install-desktop-1': 'Abra no <strong>Chrome/Edge</strong>', 'install-desktop-2': 'Clique no ícone <strong>⬇️ na barra</strong>', 'install-desktop-3': 'Confirme <strong>"Instalar"</strong>', 'new-setlist-name': 'Nome da nova setlist:', 'cant-delete-last': 'Não pode excluir a única Setlist!', 'confirm-delete-setlist': 'Excluir Setlist', 'confirm-delete': 'Remover este botão?', 'waiting-key': 'Aguardando... (ESC)', 'select-audio': 'Selecione um arquivo de áudio!', 'pix-copied': 'Chave Pix copiada! 📋', 'current-file-audio': '📁 Áudio carregado.', 'edit-btn': 'Editar', 'map-key-btn': 'Mapear Tecla' },
    'en-US': { 'new-setlist': '+ New Setlist', 'del-setlist': '- Delete', 'auto-play': 'Auto-play', 'show-keys': 'Show Keys', 'add-button': '+ Add', 'edit-mode': 'Edit Mode', 'exit-edit-mode': 'Exit Edit', 'stopped': 'Stopped', 'current-time': 'Current', 'total-time': 'Total', 'remaining-time': 'Remaining', 'stop-btn': 'STOP', 'play-pause-btn': 'PLAY', 'pause-btn': 'PAUSE', 'close-btn': 'Close', 'add-music-modal': '🎵 Add Music', 'edit-music-modal': '🎵 Edit Music', 'add-metronome-modal': '🥁 Add Metronome', 'edit-metronome-modal': '🥁 Edit Metronome', 'add-text-modal': '📝 Add Text', 'edit-text-modal': '📝 Edit Text', 'music-name': 'Name:', 'text-name': 'Text Name:', 'audio-file': 'Audio File:', 'music-volume': '🔊 Volume:', 'bpm-label': 'BPM:', 'output-channel': 'Output Channel:', 'left-channel': 'Left (L)', 'right-channel': 'Right (R)', 'metronome-sound-label': '🔊 Metronome Sound:', 'click-sound': '🔔 Click', 'cowbell-sound': '🔗 Cowbell', 'cowbell-pitch': '🎚️ Cowbell Pitch', 'cowbell-low': '🔊 Low', 'cowbell-mid': 'Mid', 'cowbell-high': '🔔 High', 'test-sound': '▶️ Test', 'cancel-btn': 'Cancel', 'save-btn': 'Save', 'continue-label': 'When finished:', 'continue-stop': 'Stop', 'continue-next': 'Continue', 'choice-title': 'What to add?', 'music': 'Music', 'metronome': 'Metronome', 'text': 'Text', 'tap-tempo': '👆 TAP TEMPO - Tap the beat', 'tap-count-label': 'Taps:', 'tap-avg-label': 'Avg:', 'confirm-delete': 'Remove?', 'waiting-key': 'Waiting...', 'select-audio': 'Select file!', 'pix-copied': 'Key copied! 📋' },
    'es-ES': { 'new-setlist': '+ Nueva', 'del-setlist': '- Eliminar', 'auto-play': 'Auto', 'show-keys': 'Teclas', 'add-button': '+ Añadir', 'edit-mode': 'Edición', 'exit-edit-mode': 'Salir', 'stopped': 'Detenido', 'current-time': 'Actual', 'total-time': 'Total', 'remaining-time': 'Restante', 'stop-btn': 'PARAR', 'play-pause-btn': 'REPRODUCIR', 'pause-btn': 'PAUSAR', 'close-btn': 'Cerrar', 'add-music-modal': '🎵 Añadir Música', 'edit-music-modal': '🎵 Editar Música', 'add-metronome-modal': '🥁 Añadir Metrónomo', 'edit-metronome-modal': '🥁 Editar Metrónomo', 'add-text-modal': '📝 Añadir Texto', 'edit-text-modal': '📝 Editar Texto', 'music-name': 'Nombre:', 'text-name': 'Nombre del Texto:', 'audio-file': 'Archivo:', 'music-volume': '🔊 Volumen:', 'bpm-label': 'BPM:', 'output-channel': 'Canal:', 'left-channel': 'Izquierdo (L)', 'right-channel': 'Derecho (R)', 'metronome-sound-label': '🔊 Sonido:', 'click-sound': '🔔 Click', 'cowbell-sound': '🔗 Cowbell', 'cowbell-pitch': '🎚️ Tono', 'cowbell-low': '🔊 Grave', 'cowbell-mid': 'Medio', 'cowbell-high': '🔔 Agudo', 'test-sound': '▶️ Probar', 'cancel-btn': 'Cancelar', 'save-btn': 'Guardar', 'continue-label': 'Al finalizar:', 'continue-stop': 'Parar', 'continue-next': 'Continuar', 'choice-title': '¿Qué añadir?', 'music': 'Música', 'metronome': 'Metrónomo', 'text': 'Texto', 'tap-tempo': '👆 TAP TEMPO - Toca el ritmo', 'tap-count-label': 'Toques:', 'tap-avg-label': 'Media:', 'confirm-delete': '¿Eliminar?', 'waiting-key': 'Esperando...', 'select-audio': '¡Seleccione!', 'pix-copied': '¡Clave copiada! 📋' },
    'fr-FR': { 'new-setlist': '+ Nouvelle', 'del-setlist': '- Suppr.', 'auto-play': 'Auto', 'show-keys': 'Touches', 'add-button': '+ Ajouter', 'edit-mode': 'Édition', 'exit-edit-mode': 'Quitter', 'stopped': 'Arrêté', 'current-time': 'Actuel', 'total-time': 'Total', 'remaining-time': 'Restant', 'stop-btn': 'ARRÊTER', 'play-pause-btn': 'LIRE', 'pause-btn': 'PAUSE', 'close-btn': 'Fermer', 'add-music-modal': '🎵 Ajouter Musique', 'edit-music-modal': '🎵 Éditer Musique', 'add-metronome-modal': '🥁 Ajouter Métronome', 'edit-metronome-modal': '🥁 Éditer Métronome', 'add-text-modal': '📝 Ajouter Texte', 'edit-text-modal': '📝 Éditer Texte', 'music-name': 'Nom:', 'text-name': 'Nom du Texte:', 'audio-file': 'Fichier:', 'music-volume': '🔊 Volume:', 'bpm-label': 'BPM:', 'output-channel': 'Canal:', 'left-channel': 'Gauche (L)', 'right-channel': 'Droite (R)', 'metronome-sound-label': '🔊 Son:', 'click-sound': '🔔 Click', 'cowbell-sound': '🔗 Cowbell', 'cowbell-pitch': '🎚️ Hauteur', 'cowbell-low': '🔊 Grave', 'cowbell-mid': 'Moyen', 'cowbell-high': '🔔 Aigu', 'test-sound': '▶️ Tester', 'cancel-btn': 'Annuler', 'save-btn': 'Enregistrer', 'continue-label': 'Quand fini:', 'continue-stop': 'Arrêter', 'continue-next': 'Continuer', 'choice-title': 'Que ajouter?', 'music': 'Musique', 'metronome': 'Métronome', 'text': 'Texte', 'tap-tempo': '👆 TAP TEMPO - Touchez le rythme', 'tap-count-label': 'Touches:', 'tap-avg-label': 'Moy:', 'confirm-delete': 'Supprimer?', 'waiting-key': 'En attente...', 'select-audio': 'Sélectionnez!', 'pix-copied': 'Clé copiée! 📋' }
};
let currentLanguage = localStorage.getItem('language') || 'pt-BR';
function changeLanguage(lang) { currentLanguage = lang; localStorage.setItem('language', lang); updateLanguage(); const labels = { 'pt-BR': 'PT', 'en-US': 'EN', 'es-ES': 'ES', 'fr-FR': 'FR' }; document.getElementById('btnLangTop').innerText = labels[lang] || 'PT'; }
function updateLanguage() { document.querySelectorAll('[data-i18n]').forEach(el => { const key = el.getAttribute('data-i18n'); const text = translations[currentLanguage]?.[key] || translations['pt-BR'][key] || key; if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') el.placeholder = text; else if (text && (text.includes('<strong>') || text.includes('<em>'))) el.innerHTML = text; else if (!(el.tagName === 'LABEL' && el.querySelector('input'))) el.innerText = text; }); if (currentLoadedTrackId) { const ct = trackList.find(t => t.id === currentLoadedTrackId); setMainButtonState(ct && ct.isMetronome ? (isMetronomePlaying ? 'playing' : 'paused') : (!player.paused && player.src ? 'playing' : 'paused')); } if (!currentLoadedTrackId) document.getElementById('currentTrackName').innerText = translations[currentLanguage]['stopped'] || 'Parado'; }
document.getElementById('languageSelect').value = currentLanguage; updateLanguage();
const langLabels = { 'pt-BR': 'PT', 'en-US': 'EN', 'es-ES': 'ES', 'fr-FR': 'FR' };
document.getElementById('btnLangTop').innerText = langLabels[currentLanguage] || 'PT';
loadSettings();

function openChoiceModal() { choiceModal.classList.add('open'); } function closeChoiceModal() { choiceModal.classList.remove('open'); }

function openMusicModal() { 
    closeChoiceModal(); 
    editingTrackId = null; 
    document.getElementById('musicName').value = ''; 
    document.getElementById('musicFile').value = ''; 
    document.getElementById('musicVolume').value = 100; 
    document.getElementById('musicVolumeDisplay').innerText = '100%'; 
    document.getElementById('monitorText').value = ''; 
    document.getElementById('monitorMode').value = 'static'; 
    document.getElementById('slideTexts').value = ''; 
    document.getElementById('showControlRole').value = 'none';
    document.getElementById('showControlDetails').style.display = 'none';
    document.getElementById('showDuration').value = 90;
    document.getElementById('showEndMessage').value = 'Obrigado a todos pelo SHOW!';
    toggleSlideTexts(); 
    selectMusicContinue('stop'); 
    musicModal.classList.add('open'); 
    document.getElementById('musicFile').onchange = function(e) { 
        if (e.target.files.length > 0 && document.getElementById('musicName').value.trim() === '') { 
            document.getElementById('musicName').value = e.target.files[0].name.replace(/\.[^/.]+$/, ""); 
        } 
    }; 
    document.getElementById('musicModalTitle').innerText = translations[currentLanguage]['add-music-modal'] || '🎵 Adicionar Música'; 
}
function closeMusicModal() { musicModal.classList.remove('open'); }

function openMetronomeModal() { 
    closeChoiceModal(); 
    editingTrackId = null; 
    document.getElementById('metronomeName').value = 'Click 120 BPM'; 
    document.getElementById('metroBPM').value = 120; 
    document.getElementById('metronomeMonitorText').value = '';
    document.getElementById('metroShowControlRole').value = 'none';
    document.getElementById('metroShowControlDetails').style.display = 'none';
    document.getElementById('metroShowDuration').value = 90;
    resetTapTempo(); 
    selectMetroChannel('left'); 
    selectMetroSound('click'); 
    document.getElementById('metroCowbellSlider').value = 50; 
    document.getElementById('metroCowbellValue').innerText = '50%'; 
    document.getElementById('metroCowbellPitch').style.display = 'none'; 
    selectedCowbellPitch = 50; 
    metronomeModal.classList.add('open'); 
    document.getElementById('metroBPM').oninput = updateMetronomeNamePreview; 
}
function closeMetronomeModal() { metronomeModal.classList.remove('open'); }

function openTextOnlyModal() {
    closeChoiceModal();
    editingTrackId = null;
    document.getElementById('textOnlyName').value = '';
    document.getElementById('textOnlyMonitorText').value = '';
    document.getElementById('textOnlyMode').value = 'static';
    document.getElementById('textShowControlRole').value = 'none';
    document.getElementById('textShowControlDetails').style.display = 'none';
    document.getElementById('textShowDuration').value = 90;
    textOnlyModal.classList.add('open');
    document.getElementById('textOnlyModalTitle').innerText = translations[currentLanguage]['add-text-modal'] || '📝 Adicionar Texto';
}
function closeTextOnlyModal() { textOnlyModal.classList.remove('open'); }

function resetTapTempo() { tapTimes = []; if (tapTimer) clearTimeout(tapTimer); document.getElementById('tapCount').innerText = '0'; document.getElementById('tapAvg').innerText = '--'; }
function updateMetronomeNamePreview() { const b = document.getElementById('metroBPM').value, s = selectedMetronomeSound === 'bell' ? 'Cowbell' : 'Click'; document.getElementById('metronomeName').value = s + ' ' + b + ' BPM'; }
function selectMusicContinue(mode) { musicContinueMode = mode; document.querySelectorAll('#musicModal .continue-btn-compact').forEach(b => b.classList.toggle('active', b.dataset.continue === mode)); }
function selectMetroChannel(ch) { selectedChannel = ch; document.querySelectorAll('#metronomeModal .channel-btn').forEach(b => b.classList.toggle('active', b.dataset.channel === ch)); }
function selectMetroSound(s) { selectedMetronomeSound = s; document.querySelectorAll('#metronomeModal .sound-btn').forEach(b => b.classList.toggle('active', b.dataset.sound === s)); document.getElementById('metroCowbellPitch').style.display = s === 'bell' ? 'block' : 'none'; updateMetronomeNamePreview(); }

// ===== MUSIC FORM SUBMIT =====
document.getElementById('musicForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const name = document.getElementById('musicName').value.trim();
    if (!name) return;
    
    const monitorText = document.getElementById('monitorText').value.trim();
    const monitorMode = document.getElementById('monitorMode').value;
    const slideTextsRaw = document.getElementById('slideTexts').value.trim();
    const slideTexts = slideTextsRaw ? slideTextsRaw.split('|').map(s => s.trim()) : [];
    
    const showControlRole = document.getElementById('showControlRole').value;
    const showDuration = parseInt(document.getElementById('showDuration').value) || 90;
    const showEndMessage = document.getElementById('showEndMessage').value.trim() || 'Obrigado a todos pelo SHOW!';
    
    if (editingTrackId) {
        const track = trackList.find(t => t.id === editingTrackId);
        if (track) {
            track.name = name;
            track.monitorText = monitorText;
            track.monitorMode = monitorMode;
            track.slideTexts = slideTexts;
            track.showControlRole = showControlRole;
            track.showDuration = showDuration;
            track.showEndMessage = showEndMessage;
            
            const fi = document.getElementById('musicFile');
            if (fi.files.length > 0) {
                if (track.url && activeBlobUrls.has(track.url)) {
                    URL.revokeObjectURL(track.url);
                    activeBlobUrls.delete(track.url);
                }
                track.blob = fi.files[0];
                track.url = URL.createObjectURL(track.blob);
                activeBlobUrls.add(track.url);
            }
            
            track.volume = parseInt(document.getElementById('musicVolume').value) / 100;
            track.continueMode = musicContinueMode;
            saveTrackToDB(track);
            closeMusicModal();
            renderGrid();
            enviarDadosAoMonitor();
        }
        return;
    }
    
    if (!document.getElementById('musicFile').files.length) {
        alert(translations[currentLanguage]['select-audio'] || 'Selecione um arquivo!');
        return;
    }
    
    const blob = document.getElementById('musicFile').files[0];
    const url = URL.createObjectURL(blob);
    activeBlobUrls.add(url);
    memoryStats.totalUrlsCreated++;
    
    let duration = 180;
    try {
        const audio = new Audio(url);
        await new Promise((resolve) => {
            audio.addEventListener('loadedmetadata', () => {
                duration = audio.duration || 180;
                resolve();
            });
            audio.load();
        });
    } catch (err) {
        console.warn('Não foi possível obter duração:', err);
    }
    
    const td = {
        id: Date.now(),
        name: name,
        artist: '',
        setlistId: currentSetlistId,
        isMetronome: false,
        isTextOnly: false,
        keyBinding: null,
        volume: parseInt(document.getElementById('musicVolume').value) / 100,
        continueMode: musicContinueMode,
        blob: blob,
        url: url,
        order: trackList.length,
        monitorText: monitorText,
        monitorMode: monitorMode,
        slideTexts: slideTexts,
        showControlRole: showControlRole,
        showDuration: showDuration,
        showEndMessage: showEndMessage,
        executado: false,
        tempos: [
            { name: 'Intro', duration: Math.floor(duration / 3) || 30, text: '' },
            { name: 'Meio', duration: Math.floor(duration / 3) || 30, text: '' },
            { name: 'Final', duration: Math.floor(duration / 3) || 30, text: '' }
        ],
        duration: duration
    };
    
    trackList.push(td);
    saveTrackToDB(td);
    closeMusicModal();
    renderGrid();
    enviarDadosAoMonitor();
});

// ===== METRONOME FORM SUBMIT =====
document.getElementById('metronomeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const name = document.getElementById('metronomeName').value.trim();
    if (!name) return;
    
    const monitorText = document.getElementById('metronomeMonitorText').value.trim();
    const showControlRole = document.getElementById('metroShowControlRole').value;
    const showDuration = parseInt(document.getElementById('metroShowDuration').value) || 90;
    
    if (editingTrackId) {
        const track = trackList.find(t => t.id === editingTrackId);
        if (track && track.isMetronome) {
            track.name = name;
            track.bpm = parseInt(document.getElementById('metroBPM').value);
            track.channel = selectedChannel;
            track.metronomeSound = selectedMetronomeSound;
            track.cowbellPitch = selectedCowbellPitch;
            track.monitorText = monitorText;
            track.showControlRole = showControlRole;
            track.showDuration = showDuration;
            saveTrackToDB(track);
            closeMetronomeModal();
            renderGrid();
            enviarDadosAoMonitor();
        }
        return;
    }
    
    const td = {
        id: Date.now(),
        name: name,
        setlistId: currentSetlistId,
        isMetronome: true,
        isTextOnly: false,
        keyBinding: null,
        bpm: parseInt(document.getElementById('metroBPM').value),
        channel: selectedChannel,
        metronomeSound: selectedMetronomeSound,
        cowbellPitch: selectedCowbellPitch,
        monitorText: monitorText,
        monitorMode: 'static',
        slideTexts: [],
        showControlRole: showControlRole,
        showDuration: showDuration,
        showEndMessage: 'Obrigado a todos pelo SHOW!',
        executado: false,
        volume: 1,
        continueMode: 'stop',
        blob: null,
        url: null,
        order: trackList.length,
        duration: 0,
        tempos: []
    };
    
    trackList.push(td);
    saveTrackToDB(td);
    closeMetronomeModal();
    renderGrid();
    enviarDadosAoMonitor();
});

// ===== TEXT ONLY FORM SUBMIT =====
document.getElementById('textOnlyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const name = document.getElementById('textOnlyName').value.trim();
    if (!name) return;
    
    const monitorText = document.getElementById('textOnlyMonitorText').value.trim();
    const monitorMode = document.getElementById('textOnlyMode').value;
    const showControlRole = document.getElementById('textShowControlRole').value;
    const showDuration = parseInt(document.getElementById('textShowDuration').value) || 90;
    
    if (!monitorText) {
        alert('Digite um texto para exibir no Monitor!');
        return;
    }
    
    if (editingTrackId) {
        const track = trackList.find(t => t.id === editingTrackId);
        if (track && track.isTextOnly) {
            track.name = name;
            track.monitorText = monitorText;
            track.monitorMode = monitorMode;
            track.showControlRole = showControlRole;
            track.showDuration = showDuration;
            saveTrackToDB(track);
            closeTextOnlyModal();
            renderGrid();
            enviarDadosAoMonitor();
        }
        return;
    }
    
    const td = {
        id: Date.now(),
        name: name,
        setlistId: currentSetlistId,
        isMetronome: false,
        isTextOnly: true,
        keyBinding: null,
        monitorText: monitorText,
        monitorMode: monitorMode,
        slideTexts: [],
        showControlRole: showControlRole,
        showDuration: showDuration,
        showEndMessage: 'Obrigado a todos pelo SHOW!',
        executado: false,
        volume: 1,
        continueMode: 'stop',
        blob: null,
        url: null,
        order: trackList.length,
        duration: 0,
        tempos: []
    };
    
    trackList.push(td);
    saveTrackToDB(td);
    closeTextOnlyModal();
    renderGrid();
    enviarDadosAoMonitor();
});

// ===== OPEN EDIT MODAL =====
function openEditModal(id) {
    const track = trackList.find(t => t.id === id);
    if (!track) return;
    
    editingTrackId = id;
    
    if (track.isMetronome) {
        document.getElementById('metronomeName').value = track.name;
        document.getElementById('metroBPM').value = track.bpm;
        document.getElementById('metronomeMonitorText').value = track.monitorText || '';
        document.getElementById('metroShowControlRole').value = track.showControlRole || 'none';
        document.getElementById('metroShowControlDetails').style.display = track.showControlRole !== 'none' ? 'block' : 'none';
        document.getElementById('metroShowDuration').value = track.showDuration || 90;
        resetTapTempo();
        selectMetroChannel(track.channel || 'left');
        selectMetroSound(track.metronomeSound || 'click');
        const sp = track.cowbellPitch !== undefined ? track.cowbellPitch : 50;
        document.getElementById('metroCowbellSlider').value = sp;
        document.getElementById('metroCowbellValue').innerText = sp + '%';
        selectedCowbellPitch = sp;
        document.getElementById('metroCowbellPitch').style.display = track.metronomeSound === 'bell' ? 'block' : 'none';
        metronomeModal.querySelector('h2').innerText = translations[currentLanguage]['edit-metronome-modal'] || '🥁 Editar Metrônomo';
        metronomeModal.classList.add('open');
        return;
    }
    
    if (track.isTextOnly) {
        document.getElementById('textOnlyName').value = track.name;
        document.getElementById('textOnlyMonitorText').value = track.monitorText || '';
        document.getElementById('textOnlyMode').value = track.monitorMode || 'static';
        document.getElementById('textShowControlRole').value = track.showControlRole || 'none';
        document.getElementById('textShowControlDetails').style.display = track.showControlRole !== 'none' ? 'block' : 'none';
        document.getElementById('textShowDuration').value = track.showDuration || 90;
        textOnlyModal.querySelector('h2').innerText = translations[currentLanguage]['edit-text-modal'] || '📝 Editar Texto';
        textOnlyModal.classList.add('open');
        return;
    }
    
    document.getElementById('musicName').value = track.name;
    document.getElementById('musicVolume').value = Math.round((track.volume || 1) * 100);
    document.getElementById('musicVolumeDisplay').innerText = Math.round((track.volume || 1) * 100) + '%';
    document.getElementById('monitorText').value = track.monitorText || '';
    document.getElementById('monitorMode').value = track.monitorMode || 'static';
    document.getElementById('slideTexts').value = (track.slideTexts || []).join(' | ');
    document.getElementById('showControlRole').value = track.showControlRole || 'none';
    document.getElementById('showControlDetails').style.display = track.showControlRole !== 'none' ? 'block' : 'none';
    document.getElementById('showDuration').value = track.showDuration || 90;
    document.getElementById('showEndMessage').value = track.showEndMessage || 'Obrigado a todos pelo SHOW!';
    toggleSlideTexts();
    selectMusicContinue(track.continueMode || 'stop');
    document.getElementById('musicFile').value = '';
    document.getElementById('musicModalTitle').innerText = translations[currentLanguage]['edit-music-modal'] || '🎵 Editar Música';
    musicModal.classList.add('open');
}

// ====================================================
//  PWA
// ====================================================
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; document.getElementById('pwaBanner').classList.add('show'); document.getElementById('installNowBtn').style.display = 'block'; document.getElementById('installDesktopBtn').style.display = 'block'; });
window.addEventListener('appinstalled', () => { deferredPrompt = null; document.getElementById('pwaBanner').classList.remove('show'); });
document.getElementById('pwaBannerInstall').addEventListener('click', async () => { if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; document.getElementById('pwaBanner').classList.remove('show'); } else openInstallModal(); });
document.getElementById('pwaBannerClose').addEventListener('click', () => document.getElementById('pwaBanner').classList.remove('show'));
document.getElementById('installNowBtn').addEventListener('click', () => { if (deferredPrompt) { deferredPrompt.prompt(); deferredPrompt = null; closeInstallModal(); } else alert('Disponível no Chrome/Edge para Android.'); });
document.getElementById('installDesktopBtn').addEventListener('click', () => { if (deferredPrompt) { deferredPrompt.prompt(); deferredPrompt = null; closeInstallModal(); } else alert('Procure o ícone na barra de endereço.'); });
function openInstallModal() { document.getElementById('installModal').classList.add('open'); detectDeviceTab(); }
function closeInstallModal() { document.getElementById('installModal').classList.remove('open'); }
function detectDeviceTab() { switchInstallTab(/iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : 'desktop'); }
function switchInstallTab(tab) { document.querySelectorAll('.install-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab)); document.querySelectorAll('.install-step-content').forEach(c => c.classList.toggle('active', c.id === 'install' + tab.charAt(0).toUpperCase() + tab.slice(1))); }
document.querySelectorAll('.install-tab').forEach(tab => tab.addEventListener('click', () => switchInstallTab(tab.dataset.tab)));

function previewCowbell() { try { unlockAudio(); if (!previewAudioContext) previewAudioContext = new (window.AudioContext || window.webkitAudioContext)(); if (previewAudioContext.state === 'suspended') previewAudioContext.resume(); const ctx = previewAudioContext, sr = ctx.sampleRate, len = Math.floor(sr * 0.2), buf = ctx.createBuffer(2, len, sr), cd = buf.getChannelData(selectedChannel === 'left' ? 0 : 1), pf = 0.5 + (selectedCowbellPitch / 100); for (let i = 0; i < len; i++) { const t = i / sr, env = Math.min(t * 500, 1) * Math.exp(-20 * t) * 0.6; cd[i] = (Math.sin(2 * Math.PI * 587 * pf * t) * 0.6 + Math.sin(2 * Math.PI * 880 * pf * t) * 0.3 + Math.sin(2 * Math.PI * 1175 * pf * t) * 0.1) * env; } const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start(0); } catch (err) {} }
let db; const dbName = "BotoeiraDB", dbVersion = 5; const dbReq = indexedDB.open(dbName, dbVersion);
dbReq.onerror = () => {}; dbReq.onsuccess = (e) => { db = e.target.result; loadSetlists(); };
dbReq.onupgradeneeded = (e) => { db = e.target.result; if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' }); if (!db.objectStoreNames.contains('setlists')) db.createObjectStore('setlists', { keyPath: 'id' }); };
function saveTrackToDB(t) { const x = { ...t }; delete x.url; db.transaction(['tracks'], 'readwrite').objectStore('tracks').put(x); }
function deleteTrackFromDB(id) { db.transaction(['tracks'], 'readwrite').objectStore('tracks').delete(id); }
function loadTracksFromDB(sid) { return new Promise(r => { const req = db.transaction(['tracks'], 'readonly').objectStore('tracks').getAll(); req.onsuccess = () => { r(req.result.filter(t => t.setlistId === sid).map(t => { if (t.blob) { const u = URL.createObjectURL(t.blob); t.url = u; activeBlobUrls.add(u); memoryStats.totalUrlsCreated++; } return t; })); }; }); }
function saveSetlistToDB(s) { db.transaction(['setlists'], 'readwrite').objectStore('setlists').put(s); }
function loadSetlistsFromDB() { return new Promise(r => { db.transaction(['setlists'], 'readonly').objectStore('setlists').getAll().onsuccess = e => r(e.target.result); }); }
function deleteSetlistFromDB(id) { db.transaction(['setlists'], 'readwrite').objectStore('setlists').delete(id); }
function revokeBlobUrlsSafely(tracks, pid = null) { let c = 0; tracks.forEach(t => { if (t.url && t.id !== pid && activeBlobUrls.has(t.url)) { URL.revokeObjectURL(t.url); activeBlobUrls.delete(t.url); t.url = null; c++; } }); if (c > 0) memoryStats.totalUrlsRevoked += c; return c; }
function cleanupSetlistBlobUrls(tracks) { return revokeBlobUrlsSafely(tracks, currentLoadedTrackId); }
async function loadSetlists() { setlists = await loadSetlistsFromDB(); if (!setlists.length) { const d = { id: Date.now(), name: 'Setlist Principal' }; setlists.push(d); saveSetlistToDB(d); } const last = localStorage.getItem('lastSetlistId'); currentSetlistId = last ? parseFloat(last) : setlists[0].id; if (!setlists.find(s => s.id === currentSetlistId)) currentSetlistId = setlists[0].id; renderSetlistSelector(); await loadCurrentSetlist(); }
function renderSetlistSelector() { setlistSelect.innerHTML = ''; const m = document.getElementById('setlistSelectMobile'); if (m) m.innerHTML = ''; setlists.forEach(s => { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; if (s.id === currentSetlistId) o.selected = true; setlistSelect.appendChild(o); if (m) { const om = document.createElement('option'); om.value = s.id; om.textContent = s.name; if (s.id === currentSetlistId) om.selected = true; m.appendChild(om); } }); }
setlistSelect.addEventListener('change', async (e) => { await forceStopEverything(); if (trackList.length) cleanupSetlistBlobUrls(trackList); currentSetlistId = parseFloat(e.target.value); localStorage.setItem('lastSetlistId', currentSetlistId); const m = document.getElementById('setlistSelectMobile'); if (m) m.value = currentSetlistId; await loadCurrentSetlist(); });
async function loadCurrentSetlist() { if (trackList.length) cleanupSetlistBlobUrls(trackList); trackList = await loadTracksFromDB(currentSetlistId); renderGrid(); }
function createNewSetlist() { const n = prompt(translations[currentLanguage]['new-setlist-name'] || 'Nome:'); if (!n || !n.trim()) return; const s = { id: Date.now(), name: n.trim() }; setlists.push(s); saveSetlistToDB(s); currentSetlistId = s.id; localStorage.setItem('lastSetlistId', currentSetlistId); renderSetlistSelector(); loadCurrentSetlist(); }
async function removeCurrentSetlist() { if (setlists.length <= 1) { alert(translations[currentLanguage]['cant-delete-last'] || 'Não pode!'); return; } const nm = setlists.find(s => s.id === currentSetlistId).name; if (confirm((translations[currentLanguage]['confirm-delete-setlist'] || 'Excluir') + ` "${nm}"?`)) { await forceStopEverything(); cleanupSetlistBlobUrls(trackList); const t = await loadTracksFromDB(currentSetlistId); t.forEach(x => deleteTrackFromDB(x.id)); deleteSetlistFromDB(currentSetlistId); setlists = setlists.filter(s => s.id !== currentSetlistId); currentSetlistId = setlists[0].id; localStorage.setItem('lastSetlistId', currentSetlistId); renderSetlistSelector(); await loadCurrentSetlist(); } }

function initAudioContext() { if (!audioContext) { audioContext = new (window.AudioContext || window.webkitAudioContext)(); createClickSound(); createBellSound(); } }
function createClickSound() { if (!audioContext) return; const sr = audioContext.sampleRate, len = Math.floor(sr * 0.05); clickBuffer = audioContext.createBuffer(1, len, sr); const cd = clickBuffer.getChannelData(0); for (let i = 0; i < len; i++) cd[i] = (Math.random() * 2 - 1) * Math.exp(-5 * i / len) * 0.5; }
function createBellSound() { if (!audioContext) return; const sr = audioContext.sampleRate, len = Math.floor(sr * 0.2); bellBuffer = audioContext.createBuffer(1, len, sr); const cd = bellBuffer.getChannelData(0), pf = 0.5 + (selectedCowbellPitch / 100); for (let i = 0; i < len; i++) { const t = i / sr, env = Math.min(t * 500, 1) * Math.exp(-20 * t) * 0.6; cd[i] = (Math.sin(2 * Math.PI * 587 * pf * t) * 0.5 + Math.sin(2 * Math.PI * 880 * pf * t) * 0.3 + Math.sin(2 * Math.PI * 1175 * pf * t) * 0.15 + Math.sin(2 * Math.PI * 1760 * pf * t) * 0.05) * env; } }

function startPreciseMetronome(bpm) {
    if (metronomeRAFId) cancelAnimationFrame(metronomeRAFId);
    if (!audioContext) initAudioContext();
    const intervalSec = 60 / bpm;
    let nextTick = audioContext.currentTime;
    function scheduleTicks() {
        if (!isMetronomePlaying) return;
        const now = audioContext.currentTime;
        while (nextTick < now + 0.1) {
            scheduleNote(nextTick);
            nextTick += intervalSec;
        }
        metronomeRAFId = requestAnimationFrame(scheduleTicks);
    }
    nextTick = audioContext.currentTime + 0.05;
    isMetronomePlaying = true;
    scheduleTicks();
}

function stopPreciseMetronome() {
    isMetronomePlaying = false;
    if (metronomeRAFId) {
        cancelAnimationFrame(metronomeRAFId);
        metronomeRAFId = null;
    }
}

function scheduleNote(time) {
    if (!audioContext) return;
    const source = audioContext.createBufferSource();
    const bufferToUse = (selectedMetronomeSound === 'bell' && bellBuffer) ? bellBuffer : clickBuffer;
    if (!bufferToUse) return;
    source.buffer = bufferToUse;
    const panner = audioContext.createStereoPanner();
    panner.pan.value = selectedChannel === 'left' ? -1 : 1;
    source.connect(panner);
    panner.connect(audioContext.destination);
    source.start(time);
}

async function forceStopEverything() {
    return new Promise((resolve) => {
        if (isMetronomePlaying) stopPreciseMetronome();
        if (player && player.src) {
            player.pause();
            player.currentTime = 0;
        }
        document.querySelectorAll('.btn-track').forEach(btn => {
            btn.classList.remove('playing', 'paused');
        });
        currentState = PlayerState.IDLE;
        currentPlayingId = null;
        currentLoadedTrackId = null;
        currentButton = null;
        document.getElementById('currentTrackName').innerText = translations[currentLanguage]['stopped'] || 'Parado';
        setMainButtonState('paused');
        updateTimeDisplay();
        enviarDadosAoMonitor();
        setTimeout(resolve, 20);
    });
}

async function loadAndPlayTrack(track, btnElement) {
    unlockAudio();
    
    if (track.showControlRole === 'start' && !showTimer.isRunning) {
        showTimer.duration = (track.showDuration || 90) * 60;
        footerTimerStart();
        addLog('🎬 Show iniciado por: ' + track.name, '');
    }
    
    if (track.showControlRole === 'end' && showTimer.isRunning) {
        const mensagem = track.showEndMessage || 'Obrigado a todos pelo SHOW!';
        showTimer.isRunning = false;
        showTimer.isPaused = false;
        clearInterval(showTimer.timerInterval);
        showTimer.timerInterval = null;
        showTimer.showEnded = true;
        updateFooterButtons('stopped');
        updateFooterTimerDisplay();
        addLog('⏹️ Show finalizado por: ' + track.name, mensagem);
        enviarDadosAoMonitor();
        enviarComandoMonitor('end', mensagem);
        salvarRelatorioShow();
        document.getElementById('currentTrackName').innerText = '🎬 FIM DO SHOW!';
        setTimeout(() => {
            document.getElementById('currentTrackName').innerText = translations[currentLanguage]['stopped'] || 'Parado';
        }, 5000);
    }
    
    if (track.isTextOnly) {
        currentPlayingId = track.id;
        currentLoadedTrackId = track.id;
        currentState = PlayerState.PLAYING_TEXT;
        document.getElementById('currentTrackName').innerText = `📝 ${track.name}`;
        track.executado = true;
        btnElement.classList.add('playing');
        setMainButtonState('playing');
        enviarDadosAoMonitor();
        return;
    }
    
    if (track.isMetronome) {
        currentPlayingId = track.id;
        currentLoadedTrackId = track.id;
        currentState = PlayerState.PLAYING_METRONOME;
        document.getElementById('currentTrackName').innerText = `♩ ${track.name} (${track.bpm} BPM)`;
        track.executado = true;
        selectedChannel = track.channel || 'left';
        selectedMetronomeSound = track.metronomeSound || 'click';
        selectedCowbellPitch = track.cowbellPitch ?? 50;
        initAudioContext();
        if (audioContext.state === 'suspended') await audioContext.resume();
        createClickSound();
        createBellSound();
        currentBPM = track.bpm;
        startPreciseMetronome(currentBPM);
        btnElement.classList.add('playing');
        setMainButtonState('playing');
        document.getElementById('timeCurrent').innerText = '--:--';
        document.getElementById('timeRemaining').innerText = '---';
        document.getElementById('timeTotal').innerText = '--:--';
        enviarDadosAoMonitor();
        return;
    }
    
    if (!track.url) return;
    
    currentPlayingId = track.id;
    currentLoadedTrackId = track.id;
    currentState = PlayerState.PLAYING_MUSIC;
    document.getElementById('currentTrackName').innerText = track.name;
    track.executado = true;
    player.src = track.url;
    player.volume = track.volume || 1;
    
    await new Promise((resolve) => {
        if (player.readyState >= 2) { resolve(); } else {
            const onCanPlay = () => { player.removeEventListener('canplay', onCanPlay); resolve(); };
            player.addEventListener('canplay', onCanPlay, { once: true });
            setTimeout(resolve, 500);
        }
    });
    
    if (checkAutoPlay.checked) {
        try {
            await player.play();
            btnElement.classList.add('playing');
            setMainButtonState('playing');
        } catch (err) {
            console.warn('Auto-play falhou:', err);
            btnElement.classList.add('paused');
            setMainButtonState('paused');
        }
    } else {
        btnElement.classList.add('paused');
        setMainButtonState('paused');
    }
    updateTimeDisplay();
    enviarDadosAoMonitor();
    currentButton = btnElement;
}

async function selectOrPlayTrack(track, btnElement) {
    if (transitionLock) { console.warn('Transição em andamento...'); return; }
    const isSameTrack = (currentPlayingId === track.id);
    const isPlaying = (currentState !== PlayerState.IDLE);
    if (isSameTrack && isPlaying) { togglePlayPause(); return; }
    transitionLock = true;
    try {
        await forceStopEverything();
        await loadAndPlayTrack(track, btnElement);
    } catch (error) { console.error('Erro na transição:', error); } finally { transitionLock = false; }
}

function togglePlayPause() {
    if (transitionLock) return;
    
    if (currentState === PlayerState.PLAYING_TEXT) {
        if (currentButton) {
            if (currentButton.classList.contains('playing')) {
                currentButton.classList.remove('playing');
                currentButton.classList.add('paused');
                setMainButtonState('paused');
            } else {
                currentButton.classList.remove('paused');
                currentButton.classList.add('playing');
                setMainButtonState('playing');
            }
        }
        enviarDadosAoMonitor();
        return;
    }
    
    if (currentState === PlayerState.PLAYING_MUSIC) {
        if (player.paused) {
            player.play().catch(e => console.warn('Play falhou:', e));
            currentButton?.classList.remove('paused');
            currentButton?.classList.add('playing');
            setMainButtonState('playing');
        } else {
            player.pause();
            currentButton?.classList.remove('playing');
            currentButton?.classList.add('paused');
            setMainButtonState('paused');
        }
        enviarDadosAoMonitor();
    }
    else if (currentState === PlayerState.PLAYING_METRONOME) {
        if (isMetronomePlaying) {
            stopPreciseMetronome();
            currentButton?.classList.remove('playing');
            currentButton?.classList.add('paused');
            setMainButtonState('paused');
        } else {
            const ct = trackList.find(t => t.id === currentPlayingId);
            if (ct && ct.isMetronome) {
                startPreciseMetronome(ct.bpm);
                currentButton?.classList.remove('paused');
                currentButton?.classList.add('playing');
                setMainButtonState('playing');
            }
        }
        enviarDadosAoMonitor();
    }
}

async function stopAudio() {
    if (transitionLock) return;
    transitionLock = true;
    await forceStopEverything();
    transitionLock = false;
}

function handleStopClick() { if (!isEditMode && !isTransitioning) stopAudio(); }
function handlePlayPauseClick() { if (!isEditMode && !isTransitioning) togglePlayPause(); }

function setMainButtonState(s) { 
    btnPlayPause.innerText = s === 'playing' ? (translations[currentLanguage]['pause-btn'] || 'PAUSAR') : (translations[currentLanguage]['play-pause-btn'] || 'TOCAR'); 
    btnPlayPause.classList.toggle('playing-state', s === 'playing'); 
}

function formatTime(s) { if (isNaN(s) || !isFinite(s)) return '00:00'; return `${Math.floor(s/60).toString().padStart(2,'0')}:${Math.floor(s%60).toString().padStart(2,'0')}`; }
function updateTimeDisplay() { 
    document.getElementById('timeCurrent').innerText = formatTime(player.currentTime); 
    const t = player.duration || 0; 
    document.getElementById('timeTotal').innerText = formatTime(t); 
    document.getElementById('timeRemaining').innerText = '-' + formatTime(t > 0 ? t - player.currentTime : 0); 
    const pb = document.getElementById('progressBar'); 
    if (pb && player.duration && !isNaN(player.duration)) { 
        pb.value = (player.currentTime / player.duration) * 1000; 
    } 
}

player.addEventListener('timeupdate', () => { 
    updateTimeDisplay(); 
    if (currentState === PlayerState.PLAYING_MUSIC) {
        enviarDadosAoMonitor();
    }
});
player.addEventListener('loadedmetadata', updateTimeDisplay);
player.addEventListener('ended', async () => {
    if (endedHandled) return;
    endedHandled = true;
    if (currentButton) currentButton.classList.remove('playing', 'paused');
    if (currentPlayingId) {
        const ft = trackList.find(t => t.id === currentPlayingId);
        if (ft && ft.continueMode === 'next') {
            const currentIndex = trackList.findIndex(t => t.id === currentPlayingId);
            const nextTrack = trackList[currentIndex + 1];
            if (nextTrack) {
                const nextBtn = document.querySelector(`.btn-track[data-id="${nextTrack.id}"]`);
                if (nextBtn) {
                    await selectOrPlayTrack(nextTrack, nextBtn);
                    endedHandled = false;
                    return;
                }
            }
        }
    }
    await forceStopEverything();
    endedHandled = false;
});

function toggleMenu() { document.getElementById('sidebarMenu').classList.toggle('open'); document.getElementById('menuOverlay').classList.toggle('open'); document.getElementById('menuToggle').classList.toggle('active'); }
function closeMenu() { document.getElementById('sidebarMenu').classList.remove('open'); document.getElementById('menuOverlay').classList.remove('open'); document.getElementById('menuToggle').classList.remove('active'); }
function openSettingsModal() { syncSettingsToModal(); document.getElementById('settingsModal').classList.add('open'); }
function closeSettingsModal() { document.getElementById('settingsModal').classList.remove('open'); }
function openAboutModal() { document.getElementById('aboutModal').classList.add('open'); }
function closeAboutModal() { document.getElementById('aboutModal').classList.remove('open'); }
function openDonateModal() { document.getElementById('donateModal').classList.add('open'); }
function closeDonateModal() { document.getElementById('donateModal').classList.remove('open'); }
function copyPixKey() { navigator.clipboard.writeText('51997160889').then(() => alert(translations[currentLanguage]['pix-copied'] || 'Chave copiada! 📋')).catch(() => prompt('Pix:', '51997160889')); }

function updBadges() { const s = checkShowKeys.checked; document.getElementById('stopKeyBadge').style.display = (s && globalKeys.stop) ? 'block' : 'none'; if (s && globalKeys.stop) document.getElementById('stopKeyBadge').innerText = globalKeys.stop; document.getElementById('playPauseKeyBadge').style.display = (s && globalKeys.playpause) ? 'block' : 'none'; if (s && globalKeys.playpause) document.getElementById('playPauseKeyBadge').innerText = globalKeys.playpause; }

globalKeys.stop = localStorage.getItem('botoeira_key_stop') || null; 
globalKeys.playpause = localStorage.getItem('botoeira_key_playpause') || null; 
updBadges();

function toggleEditMode() { 
    isEditMode = !isEditMode; 
    const b = document.getElementById('btnEditMode'); 
    b.classList.toggle('active', isEditMode); 
    b.innerText = isEditMode ? (translations[currentLanguage]['exit-edit-mode'] || 'Sair') : (translations[currentLanguage]['edit-mode'] || 'Edição'); 
    const bm = document.getElementById('btnEditModeMobile'); 
    if (bm) { bm.classList.toggle('active', isEditMode); bm.innerText = b.innerText; } 
    document.getElementById('mapStopKeyBtn').style.display = isEditMode ? 'block' : 'none'; 
    document.getElementById('mapPlayKeyBtn').style.display = isEditMode ? 'block' : 'none'; 
    updateMobileEditButton(); 
    renderGrid(); 
}

function updateMobileEditButton() { const btnM = document.getElementById('btnExitEditMobile'), tti = document.getElementById('timeTotalItem'); if (isEditMode && window.innerWidth <= 768) { btnM.classList.add('show'); if (tti) tti.style.visibility = 'hidden'; } else { btnM.classList.remove('show'); if (tti) tti.style.visibility = 'visible'; } }
window.addEventListener('resize', updateMobileEditButton);

function renderGrid() { 
    const container = document.getElementById('botoeira'); 
    const saved = { currentTrackId: currentLoadedTrackId, isPlaying: false }; 
    if (currentLoadedTrackId) { 
        const ct = trackList.find(t => t.id === currentLoadedTrackId); 
        if (ct) saved.isPlaying = ct.isMetronome ? isMetronomePlaying : (!player.paused && player.src); 
    } 
    container.innerHTML = ''; 
    trackList.forEach(track => { 
        const btn = document.createElement('div'); 
        btn.className = 'btn-track'; 
        if (track.isTextOnly) btn.classList.add('textonly');
        if (track.showControlRole === 'start') btn.classList.add('start-show');
        else if (track.showControlRole === 'end') btn.classList.add('end-show');
        else if (track.showControlRole !== 'none') btn.classList.add('show-control');
        btn.dataset.id = track.id; 
        if (isEditMode) { 
            btn.classList.add('edit-mode'); 
            btn.draggable = true; 
            btn.addEventListener('dragstart', handleDragStart); 
            btn.addEventListener('dragover', handleDragOver); 
            btn.addEventListener('dragleave', handleDragLeave); 
            btn.addEventListener('drop', handleDrop); 
            btn.addEventListener('dragend', handleDragEnd); 
            btn.addEventListener('touchstart', handleTouchStart, { passive: true }); 
            btn.addEventListener('touchmove', handleTouchMove, { passive: true }); 
            btn.addEventListener('touchend', handleTouchEnd); 
        } else btn.addEventListener('click', () => selectOrPlayTrack(track, btn)); 
        const ns = document.createElement('span'); 
        ns.innerText = track.name; 
        btn.appendChild(ns); 
        if (isEditMode) { 
            const ri = document.createElement('div'); 
            ri.className = 'reorder-icon'; 
            ri.innerHTML = '☰'; 
            btn.insertBefore(ri, btn.firstChild); 
        } 
        if (track.isMetronome) { 
            const mi = document.createElement('div'); 
            mi.className = 'metronome-icon'; 
            mi.innerText = `♩ ${track.bpm}`; 
            btn.appendChild(mi); 
        } 
        if (track.isTextOnly) { 
            const ti = document.createElement('div'); 
            ti.className = 'textonly-icon'; 
            ti.innerText = '📝'; 
            btn.appendChild(ti); 
        } 
        if (checkShowKeys.checked && track.keyBinding) { 
            const kb = document.createElement('div'); 
            kb.className = 'key-badge'; 
            kb.innerText = track.keyBinding; 
            btn.appendChild(kb); 
        } 
        if (!isEditMode && !track.isMetronome && !track.isTextOnly && track.continueMode === 'next') { 
            const cb = document.createElement('div'); 
            cb.className = 'continue-badge'; 
            cb.innerText = '>>'; 
            btn.appendChild(cb); 
        } 
        if (isEditMode) { 
            const ctrls = document.createElement('div'); 
            ctrls.className = 'track-controls'; 
            const be = document.createElement('button'); 
            be.className = 'btn-icon edit'; 
            be.innerText = '✏️ ' + (translations[currentLanguage]['edit-btn'] || 'Editar'); 
            be.onclick = (ev) => { ev.stopPropagation(); openEditModal(track.id); }; 
            const bk = document.createElement('button'); 
            bk.className = 'btn-icon key'; 
            bk.id = `mapKeyBtn_${track.id}`; 
            bk.innerText = translations[currentLanguage]['map-key-btn'] || 'Mapear Tecla'; 
            bk.onclick = (ev) => startKeyMapping(track.id, ev); 
            const bd = document.createElement('button'); 
            bd.className = 'btn-icon delete'; 
            bd.innerText = '🗑️'; 
            bd.onclick = (ev) => removeTrack(track.id, ev); 
            ctrls.appendChild(be); 
            ctrls.appendChild(bk); 
            ctrls.appendChild(bd); 
            btn.appendChild(ctrls); 
        } 
        if (track.id === saved.currentTrackId) { 
            btn.classList.add(saved.isPlaying ? 'playing' : 'paused'); 
            currentButton = btn; 
        } 
        container.appendChild(btn); 
    }); 
    if (isEditMode) trackList.forEach((t, i) => { if (t.order !== i) { t.order = i; saveTrackToDB(t); } }); 
}

function removeTrack(id, ev) { ev.stopPropagation(); if (confirm(translations[currentLanguage]['confirm-delete'] || 'Remover?')) { const tr = trackList.find(t => t.id === id); if (tr && tr.url && activeBlobUrls.has(tr.url)) { URL.revokeObjectURL(tr.url); activeBlobUrls.delete(tr.url); memoryStats.totalUrlsRevoked++; } trackList = trackList.filter(t => t.id !== id); deleteTrackFromDB(id); if (currentLoadedTrackId === id) forceStopEverything(); renderGrid(); } }

function startKeyMapping(targetId, ev) { if (ev) ev.stopPropagation(); waitingForKeyId = targetId; document.querySelectorAll('.btn-map-key').forEach(b => b.classList.remove('waiting')); const btn = targetId === 'stop' ? document.getElementById('mapStopKeyBtn') : targetId === 'playpause' ? document.getElementById('mapPlayKeyBtn') : document.getElementById(`mapKeyBtn_${targetId}`); if (btn) { btn.innerText = translations[currentLanguage]['waiting-key'] || 'Aguardando...'; btn.classList.add('waiting'); } }

document.addEventListener('keydown', (e) => { 
    if (waitingForKeyId !== null) { 
        e.preventDefault(); 
        const pk = e.key === 'Escape' ? null : (e.key === ' ' ? 'ESPAÇO' : e.key.toUpperCase()); 
        if (waitingForKeyId === 'stop' || waitingForKeyId === 'playpause') { 
            globalKeys[waitingForKeyId] = pk; 
            pk ? localStorage.setItem(`botoeira_key_${waitingForKeyId}`, pk) : localStorage.removeItem(`botoeira_key_${waitingForKeyId}`); 
            updBadges(); 
        } else { 
            const t = trackList.find(x => x.id === waitingForKeyId); 
            if (t) { t.keyBinding = pk; saveTrackToDB(t); renderGrid(); } 
        } 
        waitingForKeyId = null; 
        document.querySelectorAll('.btn-map-key.waiting').forEach(b => b.classList.remove('waiting')); 
        return; 
    } 
    if (!isEditMode && !musicModal.classList.contains('open') && !metronomeModal.classList.contains('open') && !textOnlyModal.classList.contains('open')) { 
        const pk = e.key === ' ' ? 'ESPAÇO' : e.key.toUpperCase(); 
        if (pk === globalKeys.stop) { e.preventDefault(); stopAudio(); return; } 
        if (pk === globalKeys.playpause) { e.preventDefault(); togglePlayPause(); return; } 
        const tp = trackList.find(t => t.keyBinding === pk); 
        if (tp) { e.preventDefault(); selectOrPlayTrack(tp, document.querySelector(`.btn-track[data-id="${tp.id}"]`)); } 
    } 
});

let draggedItemId = null;
function handleDragStart(e) { if (!isEditMode) return; draggedItemId = parseFloat(this.dataset.id); this.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; }
function handleDragOver(e) { if (!isEditMode) return; e.preventDefault(); if (draggedItemId !== parseFloat(this.dataset.id)) this.classList.add('drag-over'); e.dataTransfer.dropEffect = 'move'; }
function handleDragLeave(e) { if (!isEditMode) return; this.classList.remove('drag-over'); } 
function handleDragEnd(e) { if (!isEditMode) return; document.querySelectorAll('.btn-track').forEach(b => b.classList.remove('dragging', 'drag-over')); draggedItemId = null; }
function handleTouchStart(e) { if (!isEditMode) return; draggedItemId = parseFloat(e.currentTarget.dataset.id); e.currentTarget.classList.add('dragging'); }
function handleTouchMove(e) { if (!isEditMode || !draggedItemId) return; e.preventDefault(); const el = document.elementFromPoint(e.touches[0].clientX, e.touches[0].clientY); if (el && el.classList.contains('btn-track')) document.querySelectorAll('.btn-track').forEach(b => b.classList.toggle('drag-over', parseFloat(b.dataset.id) === parseFloat(el.dataset.id) && parseFloat(el.dataset.id) !== draggedItemId)); }
function handleTouchEnd(e) { if (!isEditMode || !draggedItemId) return; const el = document.elementFromPoint(e.changedTouches[0].clientX, e.changedTouches[0].clientY); if (el && el.classList.contains('btn-track') && parseFloat(el.dataset.id) !== draggedItemId) { const di = trackList.findIndex(t => t.id === draggedItemId), ti = trackList.findIndex(t => t.id === parseFloat(el.dataset.id)); if (di !== -1 && ti !== -1) { const [item] = trackList.splice(di, 1); trackList.splice(ti, 0, item); renderGrid(); } } document.querySelectorAll('.btn-track').forEach(b => b.classList.remove('dragging', 'drag-over')); draggedItemId = null; }
function handleDrop(e) { if (!isEditMode) return; e.preventDefault(); e.stopPropagation(); this.classList.remove('drag-over'); const tid = parseFloat(this.dataset.id); if (draggedItemId === tid) return; const di = trackList.findIndex(t => t.id === draggedItemId), ti = trackList.findIndex(t => t.id === tid); if (di !== -1 && ti !== -1) { const [item] = trackList.splice(di, 1); trackList.splice(ti, 0, item); renderGrid(); } draggedItemId = null; }

function unlockAudio() { 
    if (audioUnlocked) return; 
    try { 
        const tc = new (window.AudioContext || window.webkitAudioContext)(); 
        const buf = tc.createBuffer(1, 1, 22050); 
        const src = tc.createBufferSource(); 
        src.buffer = buf; 
        src.connect(tc.destination); 
        src.start(0); 
        if (tc.state === 'suspended') tc.resume(); 
        audioUnlocked = true; 
        setTimeout(() => { src.disconnect(); tc.close().catch(() => {}); }, 200); 
    } catch(e) {} 
}

document.addEventListener('touchstart', unlockAudio, { passive: true });
document.addEventListener('click', unlockAudio, { passive: true });
checkShowKeys.addEventListener('change', () => { renderGrid(); updBadges(); });

const sm = document.getElementById('setlistSelectMobile'); 
if (sm) sm.addEventListener('change', e => { document.getElementById('setlistSelect').value = e.target.value; document.getElementById('setlistSelect').dispatchEvent(new Event('change')); });
document.getElementById('checkAutoPlayMobile')?.addEventListener('change', e => { document.getElementById('checkAutoPlay').checked = e.target.checked; syncSettingsFromBar(); });
document.getElementById('checkShowKeysMobile')?.addEventListener('change', e => { document.getElementById('checkShowKeys').checked = e.target.checked; syncSettingsFromBar(); renderGrid(); updBadges(); });

const APP_VERSION = '5.0';
const versionKey = 'live_show_version';
const savedVersion = localStorage.getItem(versionKey);
if (savedVersion && savedVersion !== APP_VERSION) {
    if ('caches' in window) { caches.keys().then(names => { names.forEach(name => caches.delete(name)); }); }
    if ('serviceWorker' in navigator) { navigator.serviceWorker.getRegistrations().then(regs => { regs.forEach(reg => reg.unregister()); }).then(() => { window.location.reload(true); }); }
}
localStorage.setItem(versionKey, APP_VERSION);

// ====================================================
//  INICIALIZAÇÃO
// ====================================================
function initPlayer() {
    loadLog();
    loadMonitorConfig();
    updateFooterTimerDisplay();
    updateFooterButtons('stopped');
    initBroadcastChannel();
    
    document.querySelectorAll('.show-control-config select').forEach(sel => {
        sel.addEventListener('change', function() {
            const details = this.closest('.show-control-config').querySelector('[id$="ShowControlDetails"]');
            if (details) {
                details.style.display = this.value !== 'none' ? 'block' : 'none';
            }
        });
    });
    
    renderGrid();
    
    console.log('✅ LIVE SHOW v5.0 carregado!');
    console.log('📡 Monitor responde ao comando PLAY!');
    console.log('🎯 Botões podem iniciar ou finalizar o show!');
    console.log('⏱️ Contagem inicial configurável no Monitor!');
}

function toggleSlideTexts() {
    const mode = document.getElementById('monitorMode').value;
    const group = document.getElementById('slideTextsGroup');
    group.style.display = mode === 'slide' ? 'block' : 'none';
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPlayer);
} else {
    initPlayer();
}
