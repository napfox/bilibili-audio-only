/**
 * B站纯音频模式 — Popup 逻辑
 * 与 content script 通信，展示状态和控制
 */

// ==================== DOM 元素 ====================
const toggleBtn = document.getElementById('toggle-btn');
const statusText = document.getElementById('status-text');
const videoTitle = document.getElementById('video-title');
const videoInfoRow = document.getElementById('video-info-row');
const statusCard = document.getElementById('status-card');
const autoEnableCheck = document.getElementById('auto-enable');
const resetStatsBtn = document.getElementById('reset-stats-btn');

// 信息显示
const infoWatchTime = document.getElementById('info-watch-time');
const infoSaved = document.getElementById('info-saved');
const infoSavedPct = document.getElementById('info-saved-pct');
const gstatData = document.getElementById('gstat-data');
const gstatTime = document.getElementById('gstat-time');

// ==================== 初始化 ====================

document.addEventListener('DOMContentLoaded', async () => {
    await loadGlobalStats();
    await loadSettings();
    await queryTabStatus();
});

// ==================== 加载设置 ====================

async function loadSettings() {
    const result = await chrome.storage.local.get(['autoEnable']);
    autoEnableCheck.checked = result.autoEnable || false;
}

// ==================== 加载全局统计 ====================

async function loadGlobalStats() {
    try {
        const stats = await chrome.runtime.sendMessage({ action: 'getGlobalStats' });
        updateGlobalStatsDisplay(stats);
    } catch (e) {
        console.error('Failed to load global stats:', e);
    }
}

function updateGlobalStatsDisplay(stats) {
    const dataKB = stats.totalDataSaved || 0;
    if (dataKB >= 1024 * 1024) {
        gstatData.textContent = (dataKB / 1024 / 1024).toFixed(2) + ' GB';
    } else if (dataKB >= 1024) {
        gstatData.textContent = (dataKB / 1024).toFixed(1) + ' MB';
    } else {
        gstatData.textContent = Math.round(dataKB) + ' KB';
    }

    const timeSec = stats.totalWatchTime || 0;
    if (timeSec >= 3600) {
        gstatTime.textContent = (timeSec / 3600).toFixed(1) + ' 小时';
    } else {
        gstatTime.textContent = Math.round(timeSec / 60) + ' 分钟';
    }
}

// ==================== 查询标签页状态 ====================

async function queryTabStatus() {
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

        if (!tab || !tab.url || !tab.url.includes('bilibili.com')) {
            // 不在 B站
            setNotOnBilibili();
            return;
        }

        // 向 content script 查询状态
        const status = await chrome.tabs.sendMessage(tab.id, { action: 'getStats' });

        toggleBtn.disabled = false;

        if (status.enabled) {
            setUIState('on');
        } else {
            setUIState('off');
        }

        // 显示视频信息
        if (status.videoTitle) {
            videoInfoRow.style.display = 'flex';
            videoTitle.textContent = status.videoTitle;
        }

        // 更新本次统计数据
        updateCurrentStats(status);

        // 定时刷新
        setInterval(() => refreshStats(tab.id), 3000);

    } catch (e) {
        // content script 未就绪
        setNotOnBilibili();
    }
}

function setNotOnBilibili() {
    toggleBtn.disabled = true;
    toggleBtn.querySelector('.toggle-text').textContent = '请在B站视频页面使用';
    statusText.textContent = '非B站页面';
    statusText.className = 'status-value off';
}

function setUIState(state) {
    if (state === 'on') {
        toggleBtn.classList.add('on');
        toggleBtn.querySelector('.toggle-icon').textContent = '🔊';
        toggleBtn.querySelector('.toggle-text').textContent = '关闭纯音频模式';
        statusText.textContent = '已开启';
        statusText.className = 'status-value on';
    } else {
        toggleBtn.classList.remove('on');
        toggleBtn.querySelector('.toggle-icon').textContent = '🔇';
        toggleBtn.querySelector('.toggle-text').textContent = '开启纯音频模式';
        statusText.textContent = '未开启';
        statusText.className = 'status-value off';
    }
}

function updateCurrentStats(status) {
    if (status.watchTime !== undefined) {
        infoWatchTime.textContent = formatTime(status.watchTime);
    }
    if (status.estimatedSaved) {
        infoSaved.textContent = status.estimatedSaved.data || '0 KB';
        infoSavedPct.textContent = '~' + (status.estimatedSaved.percent || 90) + '%';
    }
}

async function refreshStats(tabId) {
    try {
        const status = await chrome.tabs.sendMessage(tabId, { action: 'getStats' });
        updateCurrentStats(status);
        if (status.enabled) {
            setUIState('on');
        } else {
            setUIState('off');
        }
    } catch (e) {
        // ignore
    }
}

// ==================== 按钮事件 ====================

toggleBtn.addEventListener('click', async () => {
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) return;

        const response = await chrome.tabs.sendMessage(tab.id, { action: 'toggle' });

        if (response && response.enabled) {
            setUIState('on');
        } else {
            setUIState('off');
        }

        // 刷新全局统计
        await loadGlobalStats();

    } catch (e) {
        console.error('Toggle failed:', e);
    }
});

// ==================== 设置事件 ====================

autoEnableCheck.addEventListener('change', async () => {
    const value = autoEnableCheck.checked;
    await chrome.runtime.sendMessage({ action: 'setAutoEnable', value });
});

// ==================== 重置统计 ====================

resetStatsBtn.addEventListener('click', async () => {
    if (confirm('确定要重置所有统计吗？')) {
        await chrome.runtime.sendMessage({ action: 'resetStats' });
        await loadGlobalStats();
    }
});

// ==================== 工具 ====================

function formatTime(seconds) {
    if (!seconds || seconds < 0) return '0:00';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
}
