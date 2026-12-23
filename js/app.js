// ========== 主应用逻辑 ==========

// 合并扩充食物数据（按食物名称去重：同名条目以原数据为准，不覆盖）
function mergeFoodData(base, extra) {
    if (!extra) return;
    ['low', 'mid', 'high'].forEach(function(level) {
        var extraLevel = extra[level];
        if (!extraLevel || !base[level]) return;
        // 收集该档位下所有已有食物名称（跨类别去重，避免同一食物出现在两个类别）
        var allNames = {};
        Object.keys(base[level].categories).forEach(function(cat) {
            base[level].categories[cat].forEach(function(f) { allNames[f.name] = true; });
        });
        Object.keys(extraLevel.categories).forEach(function(cat) {
            if (!base[level].categories[cat]) base[level].categories[cat] = [];
            extraLevel.categories[cat].forEach(function(f) {
                if (!allNames[f.name]) {
                    base[level].categories[cat].push(f);
                    allNames[f.name] = true;
                }
            });
        });
    });
}

// 应用数据修订：同名食物保留与权威值一致的条目，删除矛盾条目（含跨档位冲突）
function applyFoodFixes(db, fixMap, field) {
    if (!db || !fixMap) return;
    // 第一遍：收集每个食物名在各档位出现的条目
    var seen = {};
    ['low', 'mid', 'high'].forEach(function(level) {
        var cats = db[level].categories || {};
        Object.keys(cats).forEach(function(cat) {
            cats[cat] = cats[cat].filter(function(f) {
                if (!fixMap.hasOwnProperty(f.name)) return true;
                var correct = fixMap[f.name];
                if (f[field] !== correct) return false; // 与权威值不符，删除
                var key = f.name;
                if (seen[key]) return false;             // 已保留过一条，去重
                seen[key] = true;
                return true;
            });
        });
    });
}

var App = {
    // Toast 定时器
    toastTimer: null,

    // 初始化
    init() {
        // 1) 合并扩充食物数据（钾/磷/优质蛋白）
        if (typeof FOOD_EXTRA !== 'undefined') {
            mergeFoodData(FOOD_DATA, FOOD_EXTRA.k);
            mergeFoodData(PHOS_DATA, FOOD_EXTRA.p);
            mergeFoodData(PROTEIN_DATA, FOOD_EXTRA.pr);
        }
        // 2) 应用数据修订：全库合并后统一清理同名矛盾条目（依据第6版）
        if (typeof FOOD_FIX_DATA !== 'undefined') {
            applyFoodFixes(FOOD_DATA, FOOD_FIX_DATA.fix.k, 'k');
            applyFoodFixes(PHOS_DATA, FOOD_FIX_DATA.fix.p, 'p');
            applyFoodFixes(PROTEIN_DATA, FOOD_FIX_DATA.fix.pr, 'pr');
        }
        // 3) 合并本次新增食物（与既有名称不冲突）
        if (typeof FOOD_FIX_DATA !== 'undefined') {
            mergeFoodData(FOOD_DATA, FOOD_FIX_DATA.add.k);
            mergeFoodData(PHOS_DATA, FOOD_FIX_DATA.add.p);
            mergeFoodData(PROTEIN_DATA, FOOD_FIX_DATA.add.pr);
        }

        this.initTabNav();
        this.initMineralSwitch();
        this.initFoodTabs();

        // 初始化各模块
        RecordManager.init();
        TaskManager.init();
        StatsManager.init();
        MetricsManager.init();
        BpManager.init();
        GlucoseManager.init();
        if (typeof FinanceManager !== 'undefined') FinanceManager.init();
        // 可选功能模块显隐（根据开关状态显示/隐藏导航按钮与页面）
        if (typeof ModuleManager !== 'undefined') ModuleManager.init();
        if (typeof Backup !== 'undefined') Backup.init();

        // 初始渲染食物
        this.renderFoods('low');

        // 折叠头吸顶偏移：跟随顶部标题栏实际高度（不同设备字体缩放下也精确贴合）
        var setStickyOffset = function() {
            var headerEl = document.querySelector('.app-header');
            if (headerEl) {
                document.documentElement.style.setProperty('--sticky-offset', headerEl.offsetHeight + 'px');
            }
        };
        setStickyOffset();
        window.addEventListener('resize', setStickyOffset);

        // 注册 Service Worker
        if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('service-worker.js')
                    .catch(err => console.log('SW 注册失败:', err));
            });
        }

        // APK 内显示"检查更新"按钮（网页版无原生桥梁，保持隐藏）
        var updateBtn = document.getElementById('updateBtn');
        if (updateBtn && typeof window.NativeBridge !== 'undefined' && window.NativeBridge.checkUpdate) {
            updateBtn.classList.remove('hidden');
            // 启动后静默查一次线上版本，有新版则给按钮点红点（不下载文件、不打扰）
            if (window.NativeBridge.checkVersionSilent) {
                setTimeout(function () {
                    try { window.NativeBridge.checkVersionSilent(); } catch (e) {}
                }, 1200);
            }
        }
    },

    // 检查更新（仅 APK 内可用）
    checkUpdate() {
        if (typeof window.NativeBridge === 'undefined' || !window.NativeBridge.checkUpdate) {
            this.showToast('网页版会自动更新，无需手动检查');
            return;
        }
        this.showToast('正在检查更新…');
        try { window.NativeBridge.checkUpdate(); }
        catch (e) { this.showToast('检查失败：' + e.message); }
    },

    // 静默版本检查回调：remote > local 则点亮红点
    onVersionChecked(remoteVer, localVer) {
        var btn = document.getElementById('updateBtn');
        if (!btn) return;
        var r = parseInt(remoteVer, 10) || 0;
        var l = parseInt(localVer, 10) || 0;
        if (r > l) btn.classList.add('has-update');
        else btn.classList.remove('has-update');
    },

    // 原生层更新结果回调
    onUpdateResult(status, version) {
        if (status === 'updated') {
            this.showToast('✅ 已更新到 v' + version + '，正在刷新');
        } else if (status === 'latest') {
            this.showToast('✅ 已是最新版 v' + version);
            var btn = document.getElementById('updateBtn');
            if (btn) btn.classList.remove('has-update');
        } else {
            this.showToast('❌ 更新失败：' + version + '（请检查网络）');
        }
    },

    // 自定义确认弹窗（替代系统 confirm，去掉"网址为...的网页显示"那行字）
    confirmDialog(message, onOk, onCancel) {
        var overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        var box = document.createElement('div');
        box.className = 'modal-box confirm-dialog-box';
        var msg = document.createElement('div');
        msg.className = 'confirm-dialog-msg';
        msg.textContent = message;
        var btnRow = document.createElement('div');
        btnRow.className = 'confirm-dialog-btns';
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'confirm-btn confirm-btn-cancel';
        cancelBtn.textContent = '取消';
        var okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'confirm-btn confirm-btn-ok';
        okBtn.textContent = '确定';
        btnRow.appendChild(cancelBtn);
        btnRow.appendChild(okBtn);
        box.appendChild(msg);
        box.appendChild(btnRow);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        var close = function() { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };
        cancelBtn.onclick = function() { close(); if (onCancel) onCancel(); };
        okBtn.onclick = function() { close(); if (onOk) onOk(); };
        overlay.onclick = function(e) { if (e.target === overlay) { close(); if (onCancel) onCancel(); } };
    },

    // Tab 导航
    initTabNav() {
        const navBtns = document.querySelectorAll('.nav-btn');
        const tabPages = document.querySelectorAll('.tab-page');
        const self = this;

        // 每个 tab 各自记住滚动位置，切换时恢复，避免新页面停在旧页面的滚动高度
        this.tabScrollPos = this.tabScrollPos || {};

        navBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const tabName = btn.dataset.tab;
                var cur = document.querySelector('.tab-page.active');
                var curName = cur ? (cur.id || '').replace('tab-', '') : '';
                // 记录离开前的滚动位置
                if (curName && curName !== tabName) {
                    self.tabScrollPos[curName] = window.pageYOffset || document.documentElement.scrollTop || 0;
                }

                // 更新导航按钮状态
                navBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');

                // 更新页面显示
                tabPages.forEach(page => page.classList.remove('active'));
                var target = document.getElementById(`tab-${tabName}`);
                if (target) target.classList.add('active');

                // 恢复该 tab 自己的滚动位置（首次进入回到顶部）
                var y = self.tabScrollPos[tabName] || 0;
                this.restoreScroll(y);

                // 如果切换到统计页，刷新图表
                if (tabName === 'stats') {
                    setTimeout(() => StatsManager.refresh(), 100);
                }
                // 血压页：刷新图表（canvas 需要可见后才有正确尺寸）
                if (tabName === 'bp') {
                    setTimeout(() => BpManager.refresh(), 100);
                }
                // 血糖页：刷新图表（canvas 需要可见后才有正确尺寸）
                if (tabName === 'glucose') {
                    setTimeout(() => GlucoseManager.refresh(), 100);
                }
            });
        });
    },

    // 恢复滚动位置：立即设置一次，再在下一帧与 80ms 后校正
    // （页面高度在切换后可能异步变化，例如表格/图表渲染，导致首次 scrollTo 被截断）
    restoreScroll(y) {
        if (!y || y < 0) y = 0;
        var apply = function() {
            window.scrollTo(0, y);
        };
        apply();
        requestAnimationFrame(function() {
            apply();
            setTimeout(apply, 80);
        });
    },

    // 矿物质切换（钾/磷）
    initMineralSwitch() {
        var self = this;
        this.foodMineral = 'k';
        this.foodSearchQuery = '';
        this.foodSortMode = false;
        this.currentFoodLevel = 'low';
        var btns = document.querySelectorAll('.mineral-switch-btn');
        btns.forEach(function(btn) {
            btn.addEventListener('click', function() {
                if (self.foodMineral === btn.dataset.mineral) return;
                btns.forEach(function(b) { b.classList.remove('active'); });
                btn.classList.add('active');
                self.foodMineral = btn.dataset.mineral;
                self.updateFoodMineralUI();

                // 搜索词保留：切到磷/蛋白后直接看同一食物的另一项指标
                // 档位重置回"低"，视图按搜索词自动决定
                var tabBtns = document.querySelectorAll('.food-tab-btn');
                tabBtns.forEach(function(b) {
                    b.classList.toggle('active', b.dataset.level === 'low');
                });
                self.currentFoodLevel = 'low';
                self.applyFoodView();
            });
        });
    },

    // 统一决定食物视图：有搜索词显示搜索结果，否则显示分类列表
    applyFoodView() {
        var resultBox = document.getElementById('foodSearchResult');
        var foodList = document.getElementById('foodList');
        var q = (this.foodSearchQuery || '').trim();
        if (q !== '') {
            foodList.style.display = 'none';
            resultBox.classList.add('active');
            this.searchFoods(q.toLowerCase());
        } else {
            resultBox.classList.remove('active');
            resultBox.innerHTML = '';
            foodList.style.display = '';
            this.renderFoods(this.currentFoodLevel || 'low');
        }
    },

    // 根据当前营养素更新页面文案
    updateFoodMineralUI() {
        var m = this.foodMineral; // 'k' | 'p' | 'pr'
        var titles = {
            k: '钾含量食物参考',
            p: '磷含量食物参考',
            pr: '优质蛋白食物参考'
        };
        var intros = {
            k: '透析患者需控制钾摄入，每日建议 <strong>2-3g</strong> 钾。',
            p: '透析患者需控制磷摄入，每日建议 <strong>800-1000mg</strong> 磷。<br>💡 优选磷/蛋白比低的食物（如鸡蛋白）；加工食品中的无机磷吸收率近100%，尽量避免。',
            pr: '透析患者需<strong>保证</strong>蛋白质摄入，每日建议 <strong>1.0-1.2g/kg</strong> 体重，其中一半以上来自优质蛋白（蛋、奶、鱼、肉、大豆）。<br>💡 与钾磷不同：蛋白质按量吃够而不是越少越好；优选磷/蛋白比低的食物（标⭐者）。'
        };
        var disclaimers = {
            k: '仅供参考，以实际食物钾含量为准，以医生说法为准，不同烹饪方式会导致钾含量有所不同，请以具体实际情况为准',
            p: '仅供参考，具体以实际食物磷含量为准',
            pr: '仅供参考，具体以实际食物蛋白含量为准'
        };
        var sources = {
            k: '数据来源：《中国食物成分表·标准版（第6版）》中国疾控中心官方平台（2026-12 全库逐条核对）；个别无官方数据条目取自医院透析卫教资料',
            p: '数据来源：《中国食物成分表·标准版（第6版）》官方平台逐条核对（2026-12）；进口食品取 USDA FoodData Central、品牌饮料取产品营养标签；数值为每100g可食部，因品种产地加工而异',
            pr: '数据来源：《中国食物成分表·标准版（第6版）》官方平台逐条核对（2026-12）、USDA FoodData Central；磷/蛋白比参照 KDOQI 透析营养指南；数值为每100g可食部'
        };
        document.getElementById('foodCardTitle').textContent = titles[m] || titles.k;
        document.getElementById('foodIntro').innerHTML = intros[m] || intros.k;
        document.getElementById('foodDisclaimer').textContent = disclaimers[m] || disclaimers.k;
        document.getElementById('foodSource').textContent = sources[m] || sources.k;

        var labels = {
            k: { low: '低钾', mid: '中钾', high: '高钾' },
            p: { low: '低磷', mid: '中磷', high: '高磷' },
            pr: { low: '低蛋白', mid: '中蛋白', high: '高蛋白' }
        }[m];
        var ranges = {
            k: { low: '<150mg', mid: '150-250mg', high: '>250mg' },
            p: { low: '<100mg', mid: '100-300mg', high: '>300mg' },
            pr: { low: '<5g', mid: '5-15g', high: '>15g' }
        }[m];
        document.querySelectorAll('.food-tab-btn').forEach(function(btn) {
            btn.querySelector('.food-tab-label').textContent = labels[btn.dataset.level];
            btn.querySelector('.food-tab-range').textContent = ranges[btn.dataset.level];
        });

        // 蛋白模式下颜色语义反转：高蛋白=绿色（推荐），低蛋白=中性灰
        document.getElementById('tab-foods').classList.toggle('protein-mode', m === 'pr');
    },

    // 获取当前营养素的食物数据集
    getFoodDataSet(level) {
        var data = { k: FOOD_DATA, p: PHOS_DATA, pr: PROTEIN_DATA }[this.foodMineral || 'k'];
        return data[level];
    },

    // 获取食物的营养素数值
    getFoodVal(f) {
        if (this.foodMineral === 'p') return f.p;
        if (this.foodMineral === 'pr') return f.pr;
        return f.k;
    },

    // 获取营养素单位（蛋白为 g/100g，其余为 mg/100g）
    getFoodUnit() {
        return this.foodMineral === 'pr' ? ' g/100g' : ' mg/100g';
    },

    // 食物分类 Tab
    initFoodTabs() {
        var self = this;
        var tabBtns = document.querySelectorAll('.food-tab-btn');
        tabBtns.forEach(function(btn) {
            btn.addEventListener('click', function() {
                tabBtns.forEach(function(b) { b.classList.remove('active'); });
                btn.classList.add('active');
                // 搜索词保留：同一食物在低/中/高档间切换查看
                self.currentFoodLevel = btn.dataset.level;
                self.applyFoodView();
            });
        });

        // 搜索框实时筛选（带节流，避免输入卡顿）
        var searchInput = document.getElementById('foodSearch');
        var searchTimer = null;
        searchInput.addEventListener('input', function() {
            var keyword = this.value.trim().toLowerCase();
            self.foodSearchQuery = keyword;
            var resultBox = document.getElementById('foodSearchResult');
            var foodList = document.getElementById('foodList');

            // 立即清空旧结果，避免显示过时内容
            if (keyword === '') {
                resultBox.classList.remove('active');
                foodList.style.display = '';
                self.renderFoods(self.currentFoodLevel || 'low');
                return;
            }

            // 节流：输入后 150ms 才执行搜索
            clearTimeout(searchTimer);
            searchTimer = setTimeout(function() {
                foodList.style.display = 'none';
                resultBox.classList.add('active');
                self.searchFoods(keyword);
            }, 150);
        });

        // 阻止 iOS 下聚焦时页面缩放
        searchInput.addEventListener('focus', function() {
            this.style.fontSize = '16px';
        });
    },

    // 搜索食物
    searchFoods(keyword) {
        var results = [];
        var levels = ['low', 'mid', 'high'];
        var m = this.foodMineral || 'k';
        var levelNames = {
            k: { low: '低钾', mid: '中钾', high: '高钾' },
            p: { low: '低磷', mid: '中磷', high: '高磷' },
            pr: { low: '低蛋白', mid: '中蛋白', high: '高蛋白' }
        }[m];
        var dataset = { k: FOOD_DATA, p: PHOS_DATA, pr: PROTEIN_DATA }[m];
        var getVal = { k: function(f) { return f.k; }, p: function(f) { return f.p; }, pr: function(f) { return f.pr; } }[m];
        var unit = m === 'pr' ? ' g/100g' : ' mg/100g';

        // 遍历所有食物数据
        levels.forEach(function(level) {
            var foodData = dataset[level];
            var keys = Object.keys(foodData.categories);
            keys.forEach(function(category) {
                var foods = foodData.categories[category];
                foods.forEach(function(f) {
                    if (f.name.toLowerCase().indexOf(keyword) !== -1 ||
                        f.tip.toLowerCase().indexOf(keyword) !== -1 ||
                        category.toLowerCase().indexOf(keyword) !== -1) {
                        results.push({
                            name: f.name,
                            val: getVal(f),
                            tip: f.tip,
                            level: level,
                            levelName: levelNames[level],
                            category: category
                        });
                    }
                });
            });
        });

        var resultBox = document.getElementById('foodSearchResult');

        if (results.length === 0) {
            resultBox.innerHTML = '<div class="food-search-empty">未找到相关食物，试试其他关键词？</div>';
            return;
        }

        // 按含量从低到高排序
        results.sort(function(a, b) { return a.val - b.val; });

        var html = '<div class="food-search-result-title">找到 ' + results.length + ' 种食物</div>';
        html += '<div class="food-grid">';
        results.forEach(function(r) {
            html += '<div class="food-item ' + r.level + '">' +
                '<div class="food-item-name">' + r.name + '</div>' +
                '<div class="food-item-k">' + r.val + unit + '</div>' +
                '<div class="food-item-tip">' + (r.tip || (r.levelName + ' · ' + r.category)) + '</div>' +
                '</div>';
        });
        html += '</div>';

        resultBox.innerHTML = html;
    },

    // 渲染食物列表（按类别折叠，支持自定义类别顺序）
    renderFoods(level) {
        var self = this;
        this.currentFoodLevel = level;
        const list = document.getElementById('foodList');
        const foodData = this.getFoodDataSet(level);

        if (!foodData) return;

        let html = `<p class="food-intro"><strong>${foodData.title}</strong><br>${foodData.tip}</p>`;

        // 按用户保存的顺序排列类别（未保存过的类别按原始顺序排在后面）
        var savedOrder = this.getFoodCategoryOrder();
        var keys = Object.keys(foodData.categories);
        keys.sort(function(a, b) {
            var ia = savedOrder.indexOf(a), ib = savedOrder.indexOf(b);
            if (ia === -1 && ib === -1) return 0;
            if (ia === -1) return 1;
            if (ib === -1) return -1;
            return ia - ib;
        });

        for (var i = 0; i < keys.length; i++) {
            var category = keys[i];
            var foods = foodData.categories[category];
            var foodItemsHtml = foods.map(function(f) {
                return '<div class="food-item ' + level + '">' +
                    '<div class="food-item-name">' + f.name + '</div>' +
                    '<div class="food-item-k">' + self.getFoodVal(f) + self.getFoodUnit() + '</div>' +
                    '<div class="food-item-tip">' + f.tip + '</div>' +
                    '</div>';
            }).join('');
            // 全部类别默认折叠，由用户点击自行展开
            var expanded = false;
            var sortControls = '';
            var headerClass = 'food-category-header';
            var headerClick = 'App.toggleFoodCategory(this)';
            var groupClass = 'food-category-group';
            if (this.foodSortMode) {
                headerClass += ' sort-mode';
                headerClick = '';
                groupClass += ' sort-draggable';
                sortControls = '<span class="food-drag-handle" aria-label="按住拖动排序">≡</span>';
            }
            html += '<div class="' + groupClass + (expanded ? ' expanded' : '') + '" data-cat="' + encodeURIComponent(category) + '">' +
                '<div class="' + headerClass + '"' + (headerClick ? ' onclick="' + headerClick + '"' : '') + '>' +
                    '<span class="food-category-toggle">' + (expanded ? '▼' : '▶') + '</span>' +
                    '<span class="food-category-name">' + category + '</span>' +
                    '<span class="food-category-count">' + foods.length + ' 种</span>' +
                    sortControls +
                '</div>' +
                '<div class="food-category-body"' + (expanded ? '' : ' style="display:none"') + '>' +
                    '<div class="food-grid">' + foodItemsHtml + '</div>' +
                '</div>' +
            '</div>';
        }

        list.innerHTML = html;
        if (this.foodSortMode) this.initFoodDrag();
    },

    // ===== 类别自定义排序 =====

    // 读取用户保存的类别顺序（全局共享：钾/磷/蛋白三视图用同一份顺序，
    // 类别名能匹配上的按保存顺序排，匹配不上的按原始顺序补在后面）
    getFoodCategoryOrder() {
        try {
            var raw = localStorage.getItem('food_cat_order');
            var arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch (e) { return []; }
    },

    // 保存类别顺序
    saveFoodCategoryOrder(order) {
        localStorage.setItem('food_cat_order', JSON.stringify(order));
    },

    // 计算当前有效顺序（保存的顺序 + 未保存的类别按原始顺序补齐）
    getEffectiveCategoryOrder() {
        var foodData = this.getFoodDataSet(this.currentFoodLevel || 'low');
        var keys = Object.keys(foodData.categories);
        var saved = this.getFoodCategoryOrder().filter(function(k) { return keys.indexOf(k) !== -1; });
        var rest = keys.filter(function(k) { return saved.indexOf(k) === -1; });
        return saved.concat(rest);
    },

    // 进入/退出排序模式
    toggleFoodSortMode() {
        this.foodSortMode = !this.foodSortMode;
        var btn = document.getElementById('foodSortBtn');
        var hint = document.getElementById('foodSortHint');
        if (btn) {
            btn.textContent = this.foodSortMode ? '✓ 完成' : '⇅ 调整类别顺序';
            btn.classList.toggle('sorting', this.foodSortMode);
        }
        if (hint) hint.classList.toggle('hidden', !this.foodSortMode);
        // 排序时强制切到分类列表视图
        if (this.foodSortMode) {
            this.foodSearchQuery = '';
            document.getElementById('foodSearch').value = '';
            document.getElementById('foodSearchResult').classList.remove('active');
            document.getElementById('foodSearchResult').innerHTML = '';
            document.getElementById('foodList').style.display = '';
        }
        this.renderFoods(this.currentFoodLevel || 'low');
    },

    // 拖动排序：在排序模式下给每个类别挂手柄拖拽交互（触摸 + 鼠标）
    initFoodDrag() {
        var self = this;
        var list = document.getElementById('foodList');
        if (!list) return;

        var handles = list.querySelectorAll('.food-drag-handle');
        handles.forEach(function(handle) {
            // 触摸端：start 挂在手柄上，move/end 挂在 document（手指滑出手柄仍可拖）
            handle.addEventListener('touchstart', function(e) {
                e.preventDefault();
                self.startFoodDrag(e.touches[0].clientY, handle, e.touches[0].clientX);
            }, { passive: false });

            // 鼠标端（桌面调试）
            handle.addEventListener('mousedown', function(e) {
                e.preventDefault();
                self.startFoodDrag(e.clientY, handle, e.clientX);
            });
        });

        if (this._foodDragBound) return;
        this._foodDragBound = true;

        document.addEventListener('touchmove', function(e) {
            if (!self.dragState) return;
            e.preventDefault();
            self.onFoodDragMove(e.touches[0].clientY);
        }, { passive: false });

        document.addEventListener('touchend', function() {
            if (self.dragState) self.endFoodDrag();
        });
        document.addEventListener('touchcancel', function() {
            if (self.dragState) self.endFoodDrag();
        });

        document.addEventListener('mousemove', function(e) {
            if (self.dragState) self.onFoodDragMove(e.clientY);
        });
        document.addEventListener('mouseup', function() {
            if (self.dragState) self.endFoodDrag();
        });
    },

    // 开始拖动（由手柄事件触发，直接定位手柄所属类别）
    startFoodDrag(clientY, handleEl, clientX) {
        var target = handleEl ? handleEl.closest('.food-category-group') : null;
        if (!target) {
            var list0 = document.getElementById('foodList');
            var groups0 = list0 ? list0.querySelectorAll('.food-category-group') : [];
            for (var i = 0; i < groups0.length; i++) {
                var r0 = groups0[i].getBoundingClientRect();
                if (clientY >= r0.top && clientY <= r0.bottom) { target = groups0[i]; break; }
            }
        }
        if (!target) return;

        var rect = target.getBoundingClientRect();
        var h = rect.height;
        // 幽灵元素：脱离文档流跟随手指，避免被屏幕顶部/底部截断
        var ghost = target.cloneNode(true);
        ghost.classList.add('food-drag-ghost');
        ghost.classList.remove('dragging');
        ghost.style.height = h + 'px';
        document.body.appendChild(ghost);

        // 原位置留一个占位块，撑住布局（视觉上"挖了个洞"）
        var placeholder = document.createElement('div');
        placeholder.className = 'food-drag-placeholder';
        placeholder.style.height = h + 'px';

        this.dragState = {
            el: target,          // 逻辑定位用（在 DOM 中移动，但用 CSS 隐藏）
            ghost: ghost,        // 跟手的视觉元素
            placeholder: placeholder,
            offsetY: clientY - rect.top, // 手指在元素内的相对位置
            startY: clientY,
            elHeight: h,
            curY: clientY,
            autoScrollTimer: null,
            lastAutoScroll: 0
        };

        // 隐藏真实元素但保留占位，保证其它项立刻上移填补
        target.classList.add('dragging');
        target.parentNode.insertBefore(placeholder, target);

        this.positionGhost(clientY);
        if (navigator.vibrate) navigator.vibrate(10);
    },

    // 更新幽灵元素位置（仅钳制在视口内，保证不被截断；配合自动滚动让落点可见）
    positionGhost(clientY) {
        var st = this.dragState;
        if (!st) return;
        st.curY = clientY;
        var top = clientY - st.offsetY;
        var vh = window.innerHeight;
        if (top < 0) top = 0;
        if (top + st.elHeight > vh) top = Math.max(0, vh - st.elHeight);
        st.ghost.style.transform = 'translateY(' + top + 'px)';
    },

    // 拖动中：依据指针位置决定插入点，并处理边缘自动滚动
    onFoodDragMove(clientY) {
        var st = this.dragState;
        if (!st) return;
        this.positionGhost(clientY);
        this.handleAutoScroll(clientY);
        this.reorderByPointer(clientY);
    },

    // 根据指针位置重排（与其它项中心点比较）
    reorderByPointer(clientY) {
        var st = this.dragState;
        if (!st) return;
        var placeholder = st.placeholder;
        var list = document.getElementById('foodList');
        if (!list || !placeholder || !placeholder.parentNode) return;

        var others = Array.prototype.slice.call(
            list.querySelectorAll('.food-category-group')
        ).filter(function(g) { return g !== st.el; });

        // 找第一个"指针尚未越过其中心"的项，插到它前面
        var target = null;
        for (var i = 0; i < others.length; i++) {
            var r = others[i].getBoundingClientRect();
            if (clientY < r.top + r.height / 2) { target = others[i]; break; }
        }

        if (target) {
            if (placeholder.nextElementSibling !== target) {
                list.insertBefore(placeholder, target);
            }
        } else if (placeholder !== list.lastElementChild) {
            list.appendChild(placeholder);
        }
    },

    // 边缘自动滚动：指针进入上/下热区时滚动页面（至少 3px/帧，每帧都滚动）
    handleAutoScroll(clientY) {
        var st = this.dragState;
        if (!st) return;
        var EDGE = 90;
        var vh = window.innerHeight;
        var speed = 0;
        if (clientY < EDGE) {
            speed = -(EDGE - clientY) / EDGE * 16 - 3;
        } else if (clientY > vh - EDGE) {
            speed = (clientY - (vh - EDGE)) / EDGE * 16 + 3;
        }
        st.autoScrollSpeed = speed;
        if (speed === 0) return;

        if (st.autoScrollTimer) return; // 已在滚动中
        var self = this;
        var tick = function() {
            var s = self.dragState;
            if (!s || !s.autoScrollSpeed) { s && (s.autoScrollTimer = null); return; }
            window.scrollBy(0, s.autoScrollSpeed);
            // 滚动后重新计算插入位置
            self.reorderByPointer(s.curY);
            // 幽灵保持跟手
            self.positionGhost(s.curY);
            s.autoScrollTimer = requestAnimationFrame(tick);
        };
        st.autoScrollTimer = requestAnimationFrame(tick);
    },

    // 结束拖动
    endFoodDrag() {
        var st = this.dragState;
        if (!st) return;
        if (st.autoScrollTimer) { cancelAnimationFrame(st.autoScrollTimer); st.autoScrollTimer = null; }

        // 把真实元素挪到占位块位置，然后移除辅助元素
        if (st.placeholder.parentNode) {
            st.placeholder.parentNode.insertBefore(st.el, st.placeholder);
        }
        st.el.classList.remove('dragging');
        if (st.placeholder.parentNode) st.placeholder.parentNode.removeChild(st.placeholder);
        if (st.ghost.parentNode) st.ghost.parentNode.removeChild(st.ghost);
        this.dragState = null;

        // 落盘
        var list = document.getElementById('foodList');
        var names = Array.prototype.slice.call(
            list.querySelectorAll('.food-category-group')
        ).map(function(g) { return decodeURIComponent(g.dataset.cat); });
        this.saveFoodCategoryOrder(names);
    },

    // 上移/下移类别（保留：供无触摸环境或键盘操作）
    moveFoodCategory(catEncoded, dir) {
        var name = decodeURIComponent(catEncoded);
        var order = this.getEffectiveCategoryOrder();
        var idx = order.indexOf(name);
        var swap = idx + dir;
        if (idx === -1 || swap < 0 || swap >= order.length) return;
        var tmp = order[idx];
        order[idx] = order[swap];
        order[swap] = tmp;
        this.saveFoodCategoryOrder(order);
        this.renderFoods(this.currentFoodLevel || 'low');
    },

    // 展开/折叠食物类别
    toggleFoodCategory(headerEl) {
        var group = headerEl.parentNode;
        var body = headerEl.nextElementSibling;
        var icon = headerEl.querySelector('.food-category-toggle');
        if (group.classList.contains('expanded')) {
            group.classList.remove('expanded');
            body.style.display = 'none';
            icon.textContent = '▶';
        } else {
            group.classList.add('expanded');
            body.style.display = 'block';
            icon.textContent = '▼';
        }
    },

    // Toast 提示
    showToast(message) {
        const toast = document.getElementById('toast');
        toast.textContent = message;
        toast.classList.add('show');

        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => {
            toast.classList.remove('show');
        }, 2000);
    }
};

// 启动应用：先经授权激活，通过后由 Activation 调用 App.init()
document.addEventListener('DOMContentLoaded', () => {
    if (typeof Activation !== 'undefined' && Activation.init) {
        Activation.bind();
        Activation.init();
    } else {
        // 兜底：授权脚本缺失时仍可正常使用
        App.init();
    }
});

// ===== iOS 键盘弹收适配 =====
// 键盘收起后页面可能被推上去不回弹：只在「确实被顶飞」时修正，绝不无条件回顶部
function fixIOSKeyboard() {
    document.addEventListener('blur', function(e) {
        if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') return;
        var y = window.pageYOffset || document.documentElement.scrollTop || 0;
        // 只有页面被键盘顶到负值或异常偏移时，才回弹到 0
        if (y < 0) {
            setTimeout(function() {
                window.scrollTo(0, 0);
            }, 50);
        }
    }, true);

    // 点击空白区域时，让当前输入框失焦（收起键盘）
    // 只 blur「本次点击之前就已经聚焦」的输入框（真正的点空白收键盘场景）。
    // 若本次点击（如点编辑按钮）刚程序化 focus 了输入框，绝不能立即 blur，
    // 否则键盘刚弹出就被收起 —— 表现为「编辑的地方键盘调不出来」。
    var activeAtPointerDown = null;
    document.addEventListener('pointerdown', function() {
        activeAtPointerDown = document.activeElement;
    }, true);
    document.addEventListener('click', function(e) {
        if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'SELECT') {
            var active = document.activeElement;
            if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && active === activeAtPointerDown) {
                active.blur();
            }
        }
    });
}

// 确保输入框能获取焦点（iOS PWA 兼容）
function enhanceInputs() {
    var inputs = document.querySelectorAll('input, textarea');
    inputs.forEach(function(el) {
        // 阻止 iOS 下双击才能聚焦的问题
        el.style.cursor = 'text';
    });
}

document.addEventListener('DOMContentLoaded', function() {
    fixIOSKeyboard();
    enhanceInputs();
});
