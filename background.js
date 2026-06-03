/**
 * B站纯音频模式 — Background Service Worker
 * 管理扩展状态、图标切换、全局统计
 */

// ==================== 默认设置 ====================
const DEFAULTS = {
    audioOnlyEnabled: false,
    autoEnable: false,
    totalDataSaved: 0,      // KB
    totalWatchTime: 0,      // seconds
};

// ==================== 初始化 ====================
chrome.runtime.onInstalled.addListener(async () => {
    // 初始化存储
    const current = await chrome.storage.local.get(null);
    const toSet = {};
    for (const [key, val] of Object.entries(DEFAULTS)) {
        if (!(key in current)) toSet[key] = val;
    }
    if (Object.keys(toSet).length > 0) {
        await chrome.storage.local.set(toSet);
    }

    // 设置初始图标
    await setIcon('off');
});

// ==================== 消息处理 ====================
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'updateIcon') {
        setIcon(msg.state);
    } else if (msg.action === 'getGlobalStats') {
        getGlobalStats().then(sendResponse);
        return true; // 异步响应
    } else if (msg.action === 'resetStats') {
        chrome.storage.local.set({ totalDataSaved: 0, totalWatchTime: 0 });
        sendResponse({ ok: true });
    } else if (msg.action === 'setAutoEnable') {
        chrome.storage.local.set({ autoEnable: msg.value });
        sendResponse({ ok: true });
    }
});

// ==================== 图标管理 ====================
async function setIcon(state) {
    try {
        if (state === 'on') {
            // 使用绿色图标表示已开启
            await chrome.action.setIcon({
                path: {
                    "16": "icons/icon16_on.png",
                    "48": "icons/icon48_on.png",
                    "128": "icons/icon128_on.png",
                }
            });
            await chrome.action.setBadgeText({ text: 'ON' });
            await chrome.action.setBadgeBackgroundColor({ color: '#238636' });
            await chrome.action.setBadgeTextColor({ color: '#ffffff' });
        } else {
            // 默认灰色图标
            await chrome.action.setIcon({
                path: {
                    "16": "icons/icon16.png",
                    "48": "icons/icon48.png",
                    "128": "icons/icon128.png",
                }
            });
            await chrome.action.setBadgeText({ text: '' });
        }
    } catch (e) {
        console.error('Bilibili AO: icon update failed', e);
    }
}

// ==================== 统计 ====================
async function getGlobalStats() {
    const data = await chrome.storage.local.get([
        'totalDataSaved', 'totalWatchTime', 'audioOnlyEnabled', 'autoEnable'
    ]);
    return {
        totalDataSaved: data.totalDataSaved || 0,
        totalWatchTime: data.totalWatchTime || 0,
        audioOnlyEnabled: data.audioOnlyEnabled || false,
        autoEnable: data.autoEnable || false,
    };
}

// ==================== 标签页切换时检查状态 ====================
chrome.tabs.onActivated.addListener(async (activeInfo) => {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (tab.url && tab.url.includes('bilibili.com/video')) {
        // B站页面，查询状态
        try {
            const status = await chrome.tabs.sendMessage(activeInfo.tabId, {
                action: 'getStatus'
            });
            await setIcon(status.enabled ? 'on' : 'off');
        } catch (e) {
            // 内容脚本可能还未加载
            await setIcon('off');
        }
    } else {
        await setIcon('off');
        await chrome.action.setBadgeText({ text: '' });
    }
});

// ==================== 更新检查（标签页刷新后） ====================
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url && tab.url.includes('bilibili.com/video')) {
        // 短暂延迟等 content script 初始化
        setTimeout(async () => {
            try {
                const status = await chrome.tabs.sendMessage(tabId, {
                    action: 'getStatus'
                });
                await setIcon(status.enabled ? 'on' : 'off');
            } catch (e) {
                await setIcon('off');
            }
        }, 1500);
    }
});
