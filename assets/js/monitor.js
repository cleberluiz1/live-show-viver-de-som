// ====================================================
//  MONITOR LIVE SHOW - SEM DEBUG
// ====================================================

// ====================================================
//  ELEMENTOS
// ====================================================
const els = {
    connectionStatus: document.getElementById('connectionStatus'),
    textoPrincipal: document.getElementById('textoPrincipal'),
    slideTimer: document.getElementById('slideTimer'),
    nomeBotao: document.getElementById('nomeBotao'),
    timerCrescente: document.getElementById('timerCrescente'),
    timerShow: document.getElementById('timerShow'),
    timerDecrescente: document.getElementById('timerDecrescente'),
    statusDot: document.getElementById('statusDot'),
    statusText: document.getElementById('statusText'),
    songIndex: document.getElementById('songIndex'),
    totalSongs: document.getElementById('totalSongs'),
    btnFullscreen: document.getElementById('btnFullscreen'),
    fullscreenLabel: document.getElementById('fullscreenLabel'),
    autoFullscreen: document.getElementById('autoFullscreen'),
    arrowLeft: document.getElementById('arrowLeft'),
    arrowRight: document.getElementById('arrowRight'),
    slideIndicatorBar: document.getElementById('slideIndicatorBar'),
    slideCounter: document.getElementById('slideCounter'),
};

// ====================================================
//  ESTADO
// ====================================================
let broadcastChannel = null;
let isConnected = false;
let slideData = [];
let slideIndex = 0;
let slideTimerInterval = null;
let slideLastTime = 0;
let showEnded = false;
let currentMusicData = null;
let currentShowData = null;

// ===== ESTADO INDEPENDENTE PARA TEXT-ONLY =====
let textOnlyTimer = {
    elapsed: 0,
    isRunning: false,
    startTime: 0,
    timerInterval: null,
    totalDuration: 0,
    isManual: false
};

// ====================================================
//  INICIALIZAÇÃO
// ====================================================
function init() {
    try {
        broadcastChannel = new BroadcastChannel('live-show-channel');
        
        broadcastChannel.onmessage = function(event) {
            const data = event.data;
            
            if (data.type === 'show-data') {
                console.log('📡 ===== DADOS RECEBIDOS =====');
                console.log('📡 Dados completos:', JSON.stringify(data, null, 2));
                handleShowData(data.data);
            }
            
            if (data.type === 'show-control') {
                if (data.data.action === 'start') {
                    const countdown = parseInt(localStorage.getItem('monitor_show_countdown')) || 10;
                    iniciarCountdownShow(countdown);
                }
                if (data.data.action === 'end') {
                    finalizarShow(data.data.message || 'Obrigado a todos pelo SHOW!');
                }
            }
            
            if (data.type === 'ping') {
                isConnected = true;
                updateConnectionStatus(true);
                broadcastChannel.postMessage({ type: 'monitor-register' });
            }
        };
        
        broadcastChannel.postMessage({ type: 'monitor-register' });
        isConnected = true;
        updateConnectionStatus(true);
        
        console.log('📡 Monitor registrado no BroadcastChannel');
        console.log('📌 Setas laterais para navegar nos slides');
        
        // ===== ATALHOS DE TECLADO =====
        document.addEventListener('keydown', function(e) {
            if (slideData.length === 0) return;
            if (!currentMusicData || !currentMusicData.isTextOnly) return;
            
            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                slidePrev();
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                slideNext();
            } else if (e.key === ' ' || e.key === 'Space') {
                e.preventDefault();
                slideToggleAuto();
            }
        });
        
    } catch (error) {
        console.error('Erro ao criar BroadcastChannel:', error);
        updateConnectionStatus(false);
    }

    carregarAutoFullscreen();
    atualizarBotaoFullscreen();
}

function updateConnectionStatus(connected) {
    const el = els.connectionStatus;
    if (connected) {
        el.className = 'status online';
        el.textContent = 'Conectado';
    } else {
        el.className = 'status offline';
        el.textContent = 'Desconectado';
    }
}

// ====================================================
//  PROCESSAR DADOS
// ====================================================
function handleShowData(data) {
    const music = data.music || {};
    const show = data.show || {};
    const status = data.status || {};

    console.log('🎵 ===== MÚSICA =====');
    console.log('🎵 Nome:', music.name);
    console.log('🎵 monitorText:', music.monitorText);
    console.log('🎵 monitorMode:', music.monitorMode);
    console.log('🎵 isTextOnly:', music.isTextOnly);

    currentMusicData = music;
    currentShowData = show;

    // ===== TIMER DO SHOW =====
    const remaining = show.remaining || 0;
    const hours = Math.floor(remaining / 3600);
    const mins = Math.floor((remaining % 3600) / 60);
    const secs = Math.floor(remaining % 60);
    els.timerShow.textContent = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    
    els.timerShow.className = 'timer-show';
    if (show.warningLevel === '5min') els.timerShow.classList.add('warning');
    else if (show.warningLevel === '2min') els.timerShow.classList.add('warning');
    else if (show.warningLevel === '1min') els.timerShow.classList.add('danger');
    else if (show.warningLevel === 'end') els.timerShow.classList.add('end');

    document.body.className = '';
    if (show.warningLevel === '5min') document.body.classList.add('warning-5min');
    else if (show.warningLevel === '2min') document.body.classList.add('warning-2min');
    else if (show.warningLevel === '1min') document.body.classList.add('warning-1min');

    // ===== ATUALIZA TEXTO =====
    updateTexto(music, show);

    // ===== NOME DO BOTÃO =====
    updateNomeBotao(music);

    // ===== TIMERS =====
    updateTimers(data);

    // ===== STATUS =====
    const dot = els.statusDot;
    const statusText = els.statusText;
    if (status.isPlaying) {
        dot.className = 'status-dot playing';
        statusText.textContent = 'Tocando';
    } else if (music.timeRemaining > 0 && music.totalDuration > 0) {
        dot.className = 'status-dot paused';
        statusText.textContent = 'Pausado';
    } else {
        dot.className = 'status-dot stopped';
        statusText.textContent = 'Parado';
    }

    els.songIndex.textContent = (status.currentSongIndex || 0) + 1;
    els.totalSongs.textContent = status.totalSongs || 0;
}

function updateTimers(data) {
    const music = data.music || {};
    
    let elapsed = 0;
    if (music.isTextOnly) {
        elapsed = textOnlyTimer.elapsed || 0;
    } else if (!music.isMetronome && music.totalDuration > 0) {
        elapsed = music.totalDuration - music.timeRemaining;
    }
    const elMins = Math.floor(elapsed / 60);
    const elSecs = Math.floor(elapsed % 60);
    els.timerCrescente.textContent = `${String(elMins).padStart(2, '0')}:${String(elSecs).padStart(2, '0')}`;

    const remaining = music.timeRemaining || 0;
    const remMins = Math.floor(remaining / 60);
    const remSecs = Math.floor(remaining % 60);
    els.timerDecrescente.textContent = `${String(remMins).padStart(2, '0')}:${String(remSecs).padStart(2, '0')}`;
    
    if (music.isMetronome || (music.isTextOnly && music.totalDuration === 0)) {
        if (!music.isTextOnly) {
            els.timerCrescente.textContent = '--:--';
            els.timerDecrescente.textContent = '--:--';
        }
    }
}

function updateNomeBotao(music) {
    const el = els.nomeBotao;
    if (!music.name || music.name === 'Parado' || music.name === 'Sem nome') {
        el.innerHTML = '<span style="color:#333;">Aguardando...</span>';
        return;
    }
    let colorClass = 'destaque';
    if (music.isTextOnly) colorClass = 'text-only';
    else if (music.isMetronome) colorClass = 'metronome';
    el.innerHTML = `<span class="${colorClass}">${music.name}</span>`;
}

// ====================================================
//  TEXTO EM DESTAQUE
// ====================================================
function updateTexto(music, show) {
    const mode = music.monitorMode || 'static';
    const textEl = els.textoPrincipal;
    const timerEl = els.slideTimer;
    
    console.log('📝 ===== PROCESSANDO TEXTO =====');
    console.log('📝 Modo recebido:', mode);
    console.log('📝 isTextOnly:', music.isTextOnly);
    
    textEl.className = 'texto';
    
    // Oculta setas e indicadores por padrão
    hideSlideControls();
    
    if (!music.monitorText || music.monitorText.trim() === '') {
        console.log('⚠️ Sem texto configurado');
        textEl.className = 'texto empty';
        textEl.textContent = '📝 Sem texto configurado';
        timerEl.textContent = '';
        stopSlideTimer();
        stopTextOnlyTimer();
        return;
    }

    // ===== ESTÁTICO =====
    if (mode === 'static') {
        console.log('📌 Modo ESTÁTICO - Texto:', music.monitorText);
        textEl.className = 'texto';
        textEl.textContent = music.monitorText;
        timerEl.textContent = '';
        stopSlideTimer();
        stopTextOnlyTimer();
        return;
    }

    // ===== SLIDE =====
    if (mode === 'slide') {
        const rawText = music.monitorText || '';
        let lines = rawText.split('\n').filter(line => line.trim() !== '');
        
        console.log('📋 Linhas do monitorText:', lines);
        
        if (lines.length === 0) {
            lines = [rawText];
        }
        
        slideData = lines.map((item, index) => {
            console.log(`📋 Processando slide ${index + 1}: "${item}"`);
            
            let match = item.match(/^(\d{2}:\d{2})\s*[\|\-]\s*(.+)/);
            if (match) {
                const timeStr = match[1];
                const text = match[2].trim();
                const parts = timeStr.split(':');
                const seconds = parseInt(parts[0]) * 60 + parseInt(parts[1]);
                console.log(`✅ Slide ${index + 1}: tempo=${seconds}s, texto="${text}"`);
                return { time: seconds, text: text, raw: item };
            }
            
            match = item.match(/^(\d{2}:\d{2})\s+(.+)/);
            if (match) {
                const timeStr = match[1];
                const text = match[2].trim();
                const parts = timeStr.split(':');
                const seconds = parseInt(parts[0]) * 60 + parseInt(parts[1]);
                console.log(`✅ Slide ${index + 1} (sem sep): tempo=${seconds}s, texto="${text}"`);
                return { time: seconds, text: text, raw: item };
            }
            
            console.log(`⚠️ Slide ${index + 1} SEM TEMPO: "${item}"`);
            return { time: 0, text: item.trim(), raw: item };
        });

        slideData.sort((a, b) => a.time - b.time);
        console.log('📋 Slides ordenados:', slideData);

        const isTextOnly = music.isTextOnly;
        let currentTime = 0;
        
        if (isTextOnly) {
            currentTime = textOnlyTimer.elapsed || 0;
            console.log('📝 Text-Only: usando timer independente =', currentTime, 's');
            
            if (slideData.length > 0) {
                textOnlyTimer.totalDuration = slideData[slideData.length - 1].time;
            }
            
            showSlideControls();
        } else if (music.totalDuration > 0) {
            currentTime = music.totalDuration - music.timeRemaining;
            console.log('🎵 Música: usando tempo da música =', currentTime, 's');
        }
        
        console.log('⏱️ Tempo atual:', currentTime, 's');
        
        let activeIndex = 0;
        for (let i = 0; i < slideData.length; i++) {
            if (currentTime >= slideData[i].time) {
                activeIndex = i;
            }
        }

        slideIndex = activeIndex;
        console.log(`📺 Slide ATIVO: ${slideIndex + 1}/${slideData.length} - "${slideData[slideIndex].text}"`);
        
        textEl.textContent = slideData[slideIndex].text;

        updateSlideIndicators();
        els.slideCounter.textContent = `${slideIndex + 1}/${slideData.length}`;

        if (slideIndex < slideData.length - 1) {
            const nextTime = slideData[slideIndex + 1].time;
            const nextMins = Math.floor(nextTime / 60);
            const nextSecs = Math.floor(nextTime % 60);
            timerEl.textContent = `Próximo: ${String(nextMins).padStart(2, '0')}:${String(nextSecs).padStart(2, '0')}`;
        } else {
            timerEl.textContent = 'Último slide';
        }

        slideLastTime = currentTime;
        
        if (isTextOnly) {
            startTextOnlyTimer();
        } else {
            startSlideTimer(music, show);
        }
        return;
    }

    // ===== SCROLL VERTICAL =====
    if (mode === 'scroll') {
        console.log('📜 Modo SCROLL - Texto:', music.monitorText);
        textEl.className = 'texto scroll-vertical';
        const text = music.monitorText;
        const lines = text.split('\n').filter(line => line.trim() !== '');
        console.log('📜 Linhas:', lines.length);
        
        let content = lines.map(line => line.trim()).join('<br>');
        if (content === '') {
            content = text;
        }
        
        const duplicated = content + '<br><br>' + content;
        textEl.innerHTML = `<span class="scroll-content">${duplicated}</span>`;
        
        const scrollContent = textEl.querySelector('.scroll-content');
        if (scrollContent) {
            scrollContent.style.animation = 'none';
            scrollContent.offsetHeight;
            scrollContent.style.animation = 'scrollVertical 15s linear infinite';
            scrollContent.style.animationDelay = '1s';
        }
        
        timerEl.textContent = '';
        stopSlideTimer();
        stopTextOnlyTimer();
    }
}

// ====================================================
//  CONTROLES DE SLIDE (SETAS E INDICADORES)
// ====================================================
function showSlideControls() {
    els.arrowLeft.classList.add('active');
    els.arrowRight.classList.add('active');
    els.slideIndicatorBar.classList.add('active');
    updateSlideIndicators();
}

function hideSlideControls() {
    els.arrowLeft.classList.remove('active');
    els.arrowRight.classList.remove('active');
    els.slideIndicatorBar.classList.remove('active');
}

function updateSlideIndicators() {
    const bar = els.slideIndicatorBar;
    const dots = bar.querySelectorAll('.dot');
    dots.forEach(d => d.remove());
    
    slideData.forEach((_, i) => {
        const dot = document.createElement('span');
        dot.className = 'dot' + (i === slideIndex ? ' active' : '');
        dot.onclick = () => goToSlide(i);
        bar.insertBefore(dot, bar.querySelector('.slide-counter'));
    });
    
    els.slideCounter.textContent = `${slideIndex + 1}/${slideData.length}`;
}

// ====================================================
//  TIMER INDEPENDENTE PARA TEXT-ONLY
// ====================================================
function startTextOnlyTimer() {
    stopTextOnlyTimer();
    
    if (textOnlyTimer.elapsed >= textOnlyTimer.totalDuration && textOnlyTimer.totalDuration > 0) {
        console.log('⏹️ Timer parado: já passou do último slide');
        return;
    }
    
    console.log('▶️ Text-Only Timer iniciado');
    textOnlyTimer.isRunning = true;
    textOnlyTimer.isManual = false;
    
    if (textOnlyTimer.elapsed === 0 && slideData.length > 0) {
        textOnlyTimer.elapsed = 0;
    }
    
    textOnlyTimer.startTime = Date.now() - (textOnlyTimer.elapsed * 1000);
    
    textOnlyTimer.timerInterval = setInterval(() => {
        if (!textOnlyTimer.isRunning) return;
        if (textOnlyTimer.isManual) return;
        
        textOnlyTimer.elapsed = (Date.now() - textOnlyTimer.startTime) / 1000;
        
        if (textOnlyTimer.totalDuration > 0 && textOnlyTimer.elapsed >= textOnlyTimer.totalDuration) {
            textOnlyTimer.elapsed = textOnlyTimer.totalDuration;
            updateSlideDisplay();
            return;
        }
        
        let newIndex = 0;
        for (let i = 0; i < slideData.length; i++) {
            if (textOnlyTimer.elapsed >= slideData[i].time) {
                newIndex = i;
            }
        }
        
        if (newIndex !== slideIndex) {
            slideIndex = newIndex;
            console.log(`🔄 Slide mudou para: ${slideIndex + 1}/${slideData.length} - "${slideData[slideIndex].text}"`);
            updateSlideDisplay();
        }
    }, 200);
}

function stopTextOnlyTimer() {
    if (textOnlyTimer.timerInterval) {
        clearInterval(textOnlyTimer.timerInterval);
        textOnlyTimer.timerInterval = null;
    }
    textOnlyTimer.isRunning = false;
    console.log('⏹️ Text-Only Timer parado');
}

function updateSlideDisplay() {
    const textEl = els.textoPrincipal;
    const timerEl = els.slideTimer;
    
    if (slideData.length === 0) return;
    if (slideIndex >= slideData.length) return;
    
    textEl.textContent = slideData[slideIndex].text;
    
    updateSlideIndicators();
    
    if (slideIndex < slideData.length - 1) {
        const nextTime = slideData[slideIndex + 1].time;
        const nextMins = Math.floor(nextTime / 60);
        const nextSecs = Math.floor(nextTime % 60);
        timerEl.textContent = `Próximo: ${String(nextMins).padStart(2, '0')}:${String(nextSecs).padStart(2, '0')}`;
    } else {
        timerEl.textContent = 'Último slide';
    }
}

// ====================================================
//  CONTROLES DE NAVEGAÇÃO
// ====================================================
function slideNext() {
    if (slideData.length === 0) return;
    if (slideIndex < slideData.length - 1) {
        slideIndex++;
        textOnlyTimer.elapsed = slideData[slideIndex].time;
        textOnlyTimer.startTime = Date.now() - (textOnlyTimer.elapsed * 1000);
        textOnlyTimer.isManual = true;
        setTimeout(() => {
            textOnlyTimer.isManual = false;
        }, 2000);
        updateSlideDisplay();
        console.log(`▶️ Slide avançado para: ${slideIndex + 1}/${slideData.length}`);
    }
}

function slidePrev() {
    if (slideData.length === 0) return;
    if (slideIndex > 0) {
        slideIndex--;
        textOnlyTimer.elapsed = slideData[slideIndex].time;
        textOnlyTimer.startTime = Date.now() - (textOnlyTimer.elapsed * 1000);
        textOnlyTimer.isManual = true;
        setTimeout(() => {
            textOnlyTimer.isManual = false;
        }, 2000);
        updateSlideDisplay();
        console.log(`◀️ Slide voltou para: ${slideIndex + 1}/${slideData.length}`);
    }
}

function slideToggleAuto() {
    if (textOnlyTimer.isRunning) {
        stopTextOnlyTimer();
        console.log('⏸️ Timer pausado');
    } else {
        startTextOnlyTimer();
        console.log('▶️ Timer retomado');
    }
}

function goToSlide(index) {
    if (index < 0 || index >= slideData.length) return;
    slideIndex = index;
    textOnlyTimer.elapsed = slideData[index].time;
    textOnlyTimer.startTime = Date.now() - (textOnlyTimer.elapsed * 1000);
    textOnlyTimer.isManual = true;
    setTimeout(() => {
        textOnlyTimer.isManual = false;
    }, 2000);
    updateSlideDisplay();
    console.log(`📺 Foi para o slide: ${index + 1}/${slideData.length}`);
}

// ====================================================
//  TIMER PARA SLIDE (MÚSICA NORMAL)
// ====================================================
function startSlideTimer(music, show) {
    if (slideTimerInterval) {
        clearInterval(slideTimerInterval);
        slideTimerInterval = null;
    }

    const hasMultipleSlides = slideData.length > 1;
    if (!hasMultipleSlides || music.totalDuration <= 0) {
        console.log('⏹️ SlideTimer não iniciado');
        return;
    }

    console.log('▶️ SlideTimer iniciado com', slideData.length, 'slides');
    
    let currentTime = music.totalDuration - music.timeRemaining;
    slideLastTime = currentTime;

    slideTimerInterval = setInterval(() => {
        if (slideData.length === 0) return;

        let currentTime = music.totalDuration - music.timeRemaining;
        
        if (Math.abs(currentTime - slideLastTime) > 0.3) {
            slideLastTime = currentTime;
            
            let newIndex = 0;
            for (let i = 0; i < slideData.length; i++) {
                if (currentTime >= slideData[i].time) {
                    newIndex = i;
                }
            }
            
            if (newIndex !== slideIndex) {
                slideIndex = newIndex;
                console.log(`🔄 Slide mudou para: ${slideIndex + 1}/${slideData.length} - "${slideData[slideIndex].text}"`);
                
                const textEl = els.textoPrincipal;
                const timerEl = els.slideTimer;
                
                textEl.textContent = slideData[slideIndex].text;
                updateSlideIndicators();
                
                if (slideIndex < slideData.length - 1) {
                    const nextTime = slideData[slideIndex + 1].time;
                    const nextMins = Math.floor(nextTime / 60);
                    const nextSecs = Math.floor(nextTime % 60);
                    timerEl.textContent = `Próximo: ${String(nextMins).padStart(2, '0')}:${String(nextSecs).padStart(2, '0')}`;
                } else {
                    timerEl.textContent = 'Último slide';
                }
            }
        }
    }, 300);
}

function stopSlideTimer() {
    if (slideTimerInterval) {
        clearInterval(slideTimerInterval);
        slideTimerInterval = null;
        console.log('⏹️ SlideTimer parado');
    }
}

// ====================================================
//  FULLSCREEN
// ====================================================
function entrarFullscreen() {
    try {
        const el = document.documentElement;
        if (el.requestFullscreen) {
            el.requestFullscreen().catch(err => {
                console.warn('Fullscreen precisa de interação do usuário:', err);
            });
        } else if (el.webkitRequestFullscreen) {
            el.webkitRequestFullscreen();
        } else if (el.msRequestFullscreen) {
            el.msRequestFullscreen();
        }
    } catch (e) {
        console.warn('Fullscreen não suportado:', e);
    }
}

function toggleFullscreen() {
    if (document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement) {
        try {
            if (document.exitFullscreen) document.exitFullscreen();
            else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            else if (document.msExitFullscreen) document.msExitFullscreen();
        } catch (e) {}
    } else {
        entrarFullscreen();
    }
}

function atualizarBotaoFullscreen() {
    const isFull = !!(document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement);
    els.fullscreenLabel.textContent = isFull ? 'Sair' : 'Tela Cheia';
    els.btnFullscreen.classList.toggle('active', isFull);
}

function salvarAutoFullscreen() {
    localStorage.setItem('monitor_auto_fullscreen', els.autoFullscreen.checked ? 'true' : 'false');
}

function carregarAutoFullscreen() {
    const saved = localStorage.getItem('monitor_auto_fullscreen');
    if (saved !== null) {
        els.autoFullscreen.checked = saved === 'true';
    }
}

document.addEventListener('fullscreenchange', atualizarBotaoFullscreen);
document.addEventListener('webkitfullscreenchange', atualizarBotaoFullscreen);
document.addEventListener('msfullscreenchange', atualizarBotaoFullscreen);

// ====================================================
//  CONTAGEM REGRESSIVA
// ====================================================
let countdownActive = false;

function iniciarCountdownShow(segundos = 10) {
    if (countdownActive) return;
    countdownActive = true;
    
    let overlay = document.getElementById('countdownShow');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'countdownShow';
        overlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0,0,0,0.95); display: none;
            justify-content: center; align-items: center; z-index: 1000;
            flex-direction: column; gap: 20px;
        `;
        overlay.innerHTML = `
            <div style="font-size:48px;color:#00d2ff;font-weight:300;" id="countdownShowTexto">O show vai começar em...</div>
            <div style="font-size:180px;font-weight:800;color:#fff;line-height:1;" id="countdownShowNumero">10</div>
            <div style="width:60%;max-width:400px;height:4px;background:#222;border-radius:2px;overflow:hidden;">
                <div style="height:100%;background:linear-gradient(90deg,#00d2ff,#764ba2);width:100%;transition:width 0.3s;" id="countdownShowBarra"></div>
            </div>
            <div style="font-size:24px;color:#666;font-weight:300;" id="countdownShowSub">Prepare-se!</div>
        `;
        document.body.appendChild(overlay);
    }
    
    const numero = document.getElementById('countdownShowNumero');
    const texto = document.getElementById('countdownShowTexto');
    const barra = document.getElementById('countdownShowBarra');
    const sub = document.getElementById('countdownShowSub');
    
    overlay.style.display = 'flex';
    numero.textContent = segundos;
    texto.textContent = 'O show vai começar em...';
    barra.style.width = '100%';
    sub.textContent = 'Prepare-se!';
    
    let timer = segundos;
    
    const interval = setInterval(() => {
        timer--;
        
        if (timer <= 0) {
            clearInterval(interval);
            numero.textContent = '🚀';
            numero.style.color = '#00b894';
            texto.textContent = 'Show começou!';
            barra.style.width = '0%';
            sub.textContent = '🎵 Vai começar!';
            
            setTimeout(() => {
                overlay.style.display = 'none';
                countdownActive = false;
                enviarComandoPlayer('play');
            }, 600);
            return;
        }
        
        numero.textContent = timer;
        if (timer <= 2) {
            numero.style.color = '#ff4757';
        } else if (timer <= 3) {
            numero.style.color = '#ffaa00';
        } else {
            numero.style.color = '#fff';
        }
        barra.style.width = (timer / segundos * 100) + '%';
        
        if (timer <= 3) {
            sub.textContent = '🎵 Vai começar!';
        } else {
            sub.textContent = `Faltam ${timer} segundos...`;
        }
    }, 1000);
}

function enviarComandoPlayer(acao) {
    if (!broadcastChannel) return;
    try {
        broadcastChannel.postMessage({
            type: 'player-control',
            data: { action: acao }
        });
        console.log('🎯 Comando enviado ao Player:', acao);
    } catch (e) {
        console.error('Erro ao enviar comando:', e);
    }
}

// ====================================================
//  FIM DO SHOW
// ====================================================
function finalizarShow(mensagem) {
    if (showEnded) return;
    showEnded = true;
    
    let overlay = document.getElementById('showEndOverlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'showEndOverlay';
        overlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0,0,0,0.95); display: none;
            justify-content: center; align-items: center; z-index: 1000;
            flex-direction: column; gap: 20px;
        `;
        overlay.innerHTML = `
            <div style="font-size:80px;">🎬</div>
            <div style="font-size:72px;font-weight:800;color:#ff4757;letter-spacing:4px;">FIM DO SHOW</div>
            <div style="font-size:36px;color:#fff;font-weight:300;text-align:center;max-width:600px;" id="showEndMessage">Obrigado a todos pelo SHOW!</div>
            <div style="font-size:18px;color:#666;margin-top:10px;" id="showEndDetails"></div>
        `;
        document.body.appendChild(overlay);
    }
    
    const msg = document.getElementById('showEndMessage');
    const details = document.getElementById('showEndDetails');
    
    msg.textContent = mensagem || 'Obrigado a todos pelo SHOW!';
    
    const duracao = document.getElementById('timerShow').textContent;
    const musicas = document.getElementById('songIndex').textContent;
    const total = document.getElementById('totalSongs').textContent;
    details.textContent = `Duração: ${duracao} | Músicas executadas: ${musicas}/${total}`;
    
    overlay.style.display = 'flex';
    
    const log = {
        data: new Date().toISOString(),
        duracao: duracao,
        musicas: musicas,
        total: total,
        mensagem: mensagem
    };
    localStorage.setItem('show_end_log', JSON.stringify(log));
}

// ====================================================
//  INICIAR
// ====================================================
console.log('📺 ===== MONITOR LIVE SHOW =====');
console.log('📌 Setas laterais para navegar nos slides');
console.log('📌 ← → no teclado também funcionam');
console.log('📌 Clique nos pontos para ir direto ao slide');

init();

setTimeout(() => {
    if (!isConnected) {
        els.textoPrincipal.textContent = '🔌 Aguardando Player...';
        els.textoPrincipal.className = 'texto empty';
        els.nomeBotao.innerHTML = '<span style="color:#333;">Desconectado</span>';
    }
}, 2000);
