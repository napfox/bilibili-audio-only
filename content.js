/**
 * B站纯音频模式 — Content Script
 * 在 Bilibili 视频页面注入，控制音频模式的开关
 */

(function () {
    'use strict';

    // ==================== 状态 ====================
    let audioOnlyEnabled = false;
    let watchStartTime = null;
    let accumulatedWatchSec = 0;
    let observer = null;

    // ==================== 初始化 ====================

    async function init() {
        // 读取存储的状态
        const result = await chrome.storage.local.get([
            'audioOnlyEnabled',
            'autoEnable',
            'totalDataSaved',
            'totalWatchTime'
        ]);

        // 恢复全局统计
        if (result.totalDataSaved === undefined) {
            await chrome.storage.local.set({ totalDataSaved: 0, totalWatchTime: 0 });
        }

        // 检查是否应自动开启
        const shouldEnable = result.autoEnable || result.audioOnlyEnabled;
        if (shouldEnable) {
            enableAudioOnly(false); // 静默开启，不通知
        }

        // 监听 popup 消息
        chrome.runtime.onMessage.addListener(handleMessage);

        // 观察 DOM 变化（SPA 导航时播放器可能重建）
        startObserver();

        // 检测播放状态
        detectPlayback();
    }

    // ==================== 消息处理 ====================

    function handleMessage(msg, sender, sendResponse) {
        switch (msg.action) {
            case 'toggle':
                if (audioOnlyEnabled) {
                    disableAudioOnly();
                } else {
                    enableAudioOnly(true);
                }
                sendResponse({ enabled: audioOnlyEnabled });
                break;

            case 'enable':
                enableAudioOnly(true);
                sendResponse({ enabled: true });
                break;

            case 'disable':
                disableAudioOnly();
                sendResponse({ enabled: false });
                break;

            case 'getStatus':
                sendResponse({
                    enabled: audioOnlyEnabled,
                    watchTime: getWatchTime(),
                    videoTitle: getVideoTitle(),
                    estimatedSaved: calculateSavings(),
                });
                break;

            case 'getStats':
                sendResponse({
                    enabled: audioOnlyEnabled,
                    watchTime: getWatchTime(),
                    videoTitle: getVideoTitle(),
                    estimatedSaved: calculateSavings(),
                    videoDuration: getVideoDuration(),
                    playerExists: !!getVideoElement(),
                });
                break;

            default:
                sendResponse({ error: 'Unknown action' });
        }
    }

    // ==================== 音频模式控制 ====================

    function enableAudioOnly(showToast) {
        if (audioOnlyEnabled) return;

        const video = getVideoElement();
        if (!video) {
            if (showToast) showNotification('未检测到视频播放器', 'error');
            return;
        }

        // 添加 CSS 类
        document.documentElement.classList.add('bili-audio-only');

        // 创建音频模式覆盖层
        createAudioOverlay();

        // 开始计时
        if (!watchStartTime) {
            watchStartTime = Date.now();
        }

        audioOnlyEnabled = true;
        updateIcon('on');

        // 保存状态
        chrome.storage.local.set({ audioOnlyEnabled: true });

        if (showToast) {
            showNotification('已切换为纯音频模式 🔊', 'success');
        }

        // 监听播放以累计时间
        video.addEventListener('play', onPlay);
        video.addEventListener('pause', onPause);
        video.addEventListener('ended', onEnded);
        if (!video.paused) {
            watchStartTime = Date.now();
        }
    }

    function disableAudioOnly() {
        if (!audioOnlyEnabled) return;

        // 移除 CSS 类
        document.documentElement.classList.remove('bili-audio-only');

        // 移除覆盖层
        const overlay = document.getElementById('bili-audio-overlay');
        if (overlay) overlay.remove();

        // 保存累计时间
        if (watchStartTime) {
            accumulatedWatchSec += (Date.now() - watchStartTime) / 1000;
            watchStartTime = null;
        }

        // 更新全局统计
        saveGlobalStats();

        const video = getVideoElement();
        if (video) {
            video.removeEventListener('play', onPlay);
            video.removeEventListener('pause', onPause);
            video.removeEventListener('ended', onEnded);
        }

        audioOnlyEnabled = false;
        updateIcon('off');

        chrome.storage.local.set({ audioOnlyEnabled: false });

        showNotification('已恢复视频模式 📺', 'info');
    }

    // ==================== 播放事件 ====================

    function onPlay() {
        if (!watchStartTime) {
            watchStartTime = Date.now();
        }
    }

    function onPause() {
        if (watchStartTime) {
            accumulatedWatchSec += (Date.now() - watchStartTime) / 1000;
            watchStartTime = null;
        }
    }

    function onEnded() {
        onPause();
        saveGlobalStats();
    }

    // ==================== 覆盖层 ====================

    function createAudioOverlay() {
        // 移除旧的
        const old = document.getElementById('bili-audio-overlay');
        if (old) old.remove();

        const saved = calculateSavings();

        const overlay = document.createElement('div');
        overlay.id = 'bili-audio-overlay';
        overlay.innerHTML = `
            <div class="ao-icon">🔊</div>
            <div class="ao-title">纯音频模式</div>
            <div class="ao-subtitle">视频画面已关闭，仅播放音频</div>
            <div class="ao-waveform">
                <div class="bar"></div><div class="bar"></div><div class="bar"></div>
                <div class="bar"></div><div class="bar"></div><div class="bar"></div>
                <div class="bar"></div><div class="bar"></div>
            </div>
            <div class="ao-stats">
                <div class="ao-stat">
                    <div class="ao-stat-val" id="ao-saved-data">${saved.data}</div>
                    <div class="ao-stat-label">已省流量</div>
                </div>
                <div class="ao-stat">
                    <div class="ao-stat-val" id="ao-saved-pct">${saved.percent}%</div>
                    <div class="ao-stat-label">带宽节省</div>
                </div>
                <div class="ao-stat">
                    <div class="ao-stat-val" id="ao-watch-time">${formatTime(getWatchTime())}</div>
                    <div class="ao-stat-label">收听时长</div>
                </div>
            </div>
        `;

        // 插入到视频播放器容器中
        const videoWrap = document.querySelector('.bpx-player-video-wrap') ||
                         document.querySelector('.bilibili-player-video-wrap');
        if (videoWrap) {
            // 确保父元素为 relative 定位
            videoWrap.style.position = 'relative';
            videoWrap.appendChild(overlay);
        }

        // 定时更新统计数据
        setInterval(updateOverlayStats, 5000);
    }

    function updateOverlayStats() {
        if (!audioOnlyEnabled) return;

        const saved = calculateSavings();
        const savedData = document.getElementById('ao-saved-data');
        const savedPct = document.getElementById('ao-saved-pct');
        const watchTime = document.getElementById('ao-watch-time');

        if (savedData) savedData.textContent = saved.data;
        if (savedPct) savedPct.textContent = saved.percent + '%';
        if (watchTime) watchTime.textContent = formatTime(getWatchTime());
    }

    // ==================== 统计计算 ====================

    function getWatchTime() {
        let sec = accumulatedWatchSec;
        if (watchStartTime) {
            sec += (Date.now() - watchStartTime) / 1000;
        }
        return Math.floor(sec);
    }

    /**
     * 估算节省的流量
     * 假设：
     *   - B站 1080p 视频码率: ~3000 kbps (视频 2800 + 音频 200)
     *   - B站 720p 视频码率:  ~1500 kbps (视频 1350 + 音频 150)
     *   - 纯音频节省约 85-93%
     */
    function calculateSavings() {
        const watchSec = getWatchTime();
        // 以 1080p 估算：视频码率约 2800 kbps, 即 350 KB/s
        const estimatedVideoBitrate = 350; // KB/s
        const savedKB = watchSec * estimatedVideoBitrate;

        let savedStr;
        if (savedKB < 1024) {
            savedStr = Math.round(savedKB) + ' KB';
        } else if (savedKB < 1024 * 1024) {
            savedStr = (savedKB / 1024).toFixed(1) + ' MB';
        } else {
            savedStr = (savedKB / 1024 / 1024).toFixed(2) + ' GB';
        }

        return {
            data: savedStr,
            percent: 90, // 约节省 90% 带宽
            kb: Math.round(savedKB),
        };
    }

    async function saveGlobalStats() {
        const saved = calculateSavings();
        const watchSec = getWatchTime();

        const result = await chrome.storage.local.get(['totalDataSaved', 'totalWatchTime']);
        const prevData = result.totalDataSaved || 0;
        const prevTime = result.totalWatchTime || 0;

        await chrome.storage.local.set({
            totalDataSaved: prevData + saved.kb,
            totalWatchTime: prevTime + watchSec,
        });

        // 重置本地计数
        accumulatedWatchSec = 0;
        watchStartTime = null;
    }

    // ==================== DOM 工具 ====================

    function getVideoElement() {
        // B站新版播放器
        let video = document.querySelector('.bpx-player-video-wrap video') ||
                   document.querySelector('.bilibili-player-video-wrap video') ||
                   document.querySelector('#bilibili-player video') ||
                   document.querySelector('video[src*="bilibili"]');

        // 搜索所有 video 元素，找 B站相关的
        if (!video) {
            const videos = document.querySelectorAll('video');
            for (const v of videos) {
                const src = v.src || v.querySelector('source')?.src || '';
                if (src.includes('bilivideo') || src.includes('bilibili') || src.includes('.m3u8')) {
                    video = v;
                    break;
                }
            }
            // 如果还是没找到，取页面上最大的 video
            if (!video && videos.length > 0) {
                let maxW = 0;
                for (const v of videos) {
                    if (v.videoWidth > maxW) {
                        maxW = v.videoWidth;
                        video = v;
                    }
                }
            }
        }

        return video;
    }

    function getVideoTitle() {
        // B站视频标题
        const titleEl = document.querySelector('.video-title') ||
                       document.querySelector('h1.video-title') ||
                       document.querySelector('.video-info-title') ||
                       document.querySelector('[data-title]') ||
                       document.querySelector('title');
        return titleEl ? titleEl.textContent.trim() : '未知视频';
    }

    function getVideoDuration() {
        const video = getVideoElement();
        return video ? video.duration : 0;
    }

    // ==================== DOM 观察 ====================

    function startObserver() {
        // B站是 SPA，切换视频时播放器可能销毁重建
        observer = new MutationObserver((mutations) => {
            // 检查是否新增了 video 元素
            for (const m of mutations) {
                for (const node of m.addedNodes) {
                    if (node.nodeName === 'VIDEO' ||
                        (node.querySelector && node.querySelector('video'))) {
                        // 播放器重建了，重新应用模式
                        if (audioOnlyEnabled) {
                            // 短暂延迟等播放器初始化完成
                            setTimeout(() => {
                                createAudioOverlay();
                                const video = getVideoElement();
                                if (video) {
                                    video.addEventListener('play', onPlay);
                                    video.addEventListener('pause', onPause);
                                    video.addEventListener('ended', onEnded);
                                }
                            }, 1500);
                        }
                        return;
                    }
                }
            }
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true,
        });
    }

    // ==================== 播放检测 ====================

    function detectPlayback() {
        // 定期检测是否有视频播放
        setInterval(() => {
            if (!audioOnlyEnabled) return;

            const video = getVideoElement();
            if (video && !video.paused && !watchStartTime) {
                watchStartTime = Date.now();
            }
        }, 3000);
    }

    // ==================== 通知 ====================

    function showNotification(msg, type) {
        // 创建轻量 toast
        const toast = document.createElement('div');
        toast.className = 'bili-ao-toast';
        const colors = {
            success: { bg: '#238636', border: '#2ea043' },
            error: { bg: '#da3633', border: '#f85149' },
            info: { bg: '#1f6feb', border: '#388bfd' },
        };
        const c = colors[type] || colors.info;
        toast.style.cssText = `
            position: fixed; top: 20px; right: 20px; z-index: 99999;
            padding: 12px 20px; border-radius: 8px;
            background: ${c.bg}; border: 1px solid ${c.border};
            color: #fff; font-size: 14px; font-weight: 600;
            font-family: "Microsoft YaHei UI", sans-serif;
            box-shadow: 0 4px 16px rgba(0,0,0,0.3);
            animation: aoToastIn 0.3s ease, aoToastOut 0.3s ease 2.5s forwards;
            pointer-events: none;
        `;
        toast.textContent = msg;
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 3000);
    }

    // Toast 动画
    const toastStyle = document.createElement('style');
    toastStyle.textContent = `
        @keyframes aoToastIn {
            from { opacity: 0; transform: translateX(80px); }
            to { opacity: 1; transform: translateX(0); }
        }
        @keyframes aoToastOut {
            from { opacity: 1; transform: translateX(0); }
            to { opacity: 0; transform: translateX(80px); }
        }
    `;
    document.head.appendChild(toastStyle);

    // ==================== 图标更新 ====================

    function updateIcon(state) {
        chrome.runtime.sendMessage({
            action: 'updateIcon',
            state: state,
        }).catch(() => {});
    }

    // ==================== 工具函数 ====================

    function formatTime(seconds) {
        if (!seconds || seconds < 0) return '0:00';
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);
        if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        return `${m}:${String(s).padStart(2, '0')}`;
    }

    // ==================== 启动 ====================
    init();
})();
