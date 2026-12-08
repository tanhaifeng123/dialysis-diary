// ========== 血糖记录模块（可选功能，由「功能模块」开关控制显隐） ==========

var GlucoseManager = {
    STORAGE_KEY: 'dialysis_glucose',
    records: [],
    editingId: null,
    chart: null,
    chartRange: 14, // 趋势图显示最近 N 条

    // 测量时点
    TIMINGS: [
        { key: 'fasting',   name: '空腹' },
        { key: 'breakfast', name: '早餐后' },
        { key: 'lunch',     name: '午餐后' },
        { key: 'dinner',    name: '晚餐后' },
        { key: 'bedtime',   name: '睡前' },
        { key: 'random',    name: '随机' }
    ],

    // 血糖分级（mmol/L，透析患者常用参考范围）
    // 依据《中国糖尿病防治指南》及透析患者血糖管理共识，仅供自我监测参考
    LEVELS: [
        { key: 'low',    name: '偏低',   cls: 'gl-low',    tip: '血糖偏低，如有心慌出汗请尽快进食并告知医生' },
        { key: 'normal', name: '正常',   cls: 'gl-normal', tip: '血糖在参考范围内' },
        { key: 'high1',  name: '偏高',   cls: 'gl-high1',  tip: '血糖略高，注意饮食控制' },
        { key: 'high2',  name: '较高',   cls: 'gl-high2',  tip: '血糖较高，建议关注并咨询医生' },
        { key: 'high3',  name: '很高',   cls: 'gl-high3',  tip: '血糖过高，请尽快联系医生' }
    ],

    init() {
        this.load();
        this.setDefaultDateTime();
        this.render();
        this.bindEvents();
    },

    // ===== 数据读写 =====
    load() {
        var data = localStorage.getItem(this.STORAGE_KEY);
        this.records = data ? JSON.parse(data) : [];
    },

    save() {
        localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.records));
    },

    defaultDateTime() {
        var d = new Date();
        var p = function(n) { return n < 10 ? '0' + n : '' + n; };
        return {
            date: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()),
            time: p(d.getHours()) + ':' + p(d.getMinutes())
        };
    },

    setDefaultDateTime() {
        var dt = this.defaultDateTime();
        var dateEl = document.getElementById('glDate');
        var timeEl = document.getElementById('glTime');
        if (dateEl) dateEl.value = dt.date;
        if (timeEl) timeEl.value = dt.time;
    },

    todayStr() {
        return this.defaultDateTime().date;
    },

    // ===== 表单展开/收起 =====
    expandForm() {
        var card = document.getElementById('glFormCard');
        var body = document.getElementById('glFormBody');
        var icon = document.getElementById('glFormIcon');
        if (card) card.classList.remove('collapsed');
        if (body) body.style.display = 'block';
        if (icon) icon.textContent = '▼';
    },

    collapseForm() {
        var card = document.getElementById('glFormCard');
        var body = document.getElementById('glFormBody');
        var icon = document.getElementById('glFormIcon');
        if (card) card.classList.add('collapsed');
        if (body) body.style.display = 'none';
        if (icon) icon.textContent = '▶';
    },

    toggleForm() {
        var body = document.getElementById('glFormBody');
        if (!body) return;
        if (body.style.display === 'none') this.expandForm();
        else this.collapseForm();
    },

    bindEvents() {
        var self = this;
        var form = document.getElementById('glForm');
        if (form) {
            form.addEventListener('submit', function(e) {
                e.preventDefault();
                self.saveRecord();
            });
        }
        var cancelBtn = document.getElementById('cancelGlEditBtn');
        if (cancelBtn) {
            cancelBtn.addEventListener('click', function() { self.cancelEdit(); });
        }
    },

    // ===== 分级判定 =====
    // 血糖值与测量时点相关，这里按「是否空腹」给不同阈值
    levelOf(value, timing) {
        if (value === null || value === undefined || value === '') return null;
        var v = parseFloat(value);
        if (isNaN(v)) return null;
        var isFasting = (timing === 'fasting');
        // 低血糖：<3.9 mmol/L
        if (v < 3.9) return this.LEVELS[0];
        if (isFasting) {
            // 空腹：3.9-6.1 正常，6.1-7.0 偏高，7.0-11.1 较高，>=11.1 很高
            if (v < 6.1) return this.LEVELS[1];
            if (v < 7.0) return this.LEVELS[2];
            if (v < 11.1) return this.LEVELS[3];
            return this.LEVELS[4];
        }
        // 餐后/睡前/随机：3.9-7.8 正常，7.8-11.1 偏高，11.1-13.9 较高，>=13.9 很高
        if (v < 7.8) return this.LEVELS[1];
        if (v < 11.1) return this.LEVELS[2];
        if (v < 13.9) return this.LEVELS[3];
        return this.LEVELS[4];
    },

    timingName(key) {
        var t = this.TIMINGS.find(function(x) { return x.key === key; });
        return t ? t.name : '随机';
    },

    // ===== 保存（新增/更新） =====
    saveRecord() {
        var self = this;
        var valueRaw = document.getElementById('glValue').value;
        var value = parseFloat(valueRaw);
        var timing = document.getElementById('glTiming').value;
        var dialysisEl = document.getElementById('glDialysis');
        var dialysis = dialysisEl ? !!dialysisEl.checked : false;
        var date = document.getElementById('glDate').value;
        var time = document.getElementById('glTime').value;
        var noteEl = document.getElementById('glNote');
        var note = noteEl ? noteEl.value.trim() : '';

        if (valueRaw === '' || isNaN(value)) {
            App.showToast('请填写血糖值');
            return;
        }
        if (value < 1 || value > 40) {
            App.showToast('血糖值应在 1-40 mmol/L 之间，请检查');
            return;
        }
        if (!date) {
            App.showToast('请选择日期');
            return;
        }

        if (this.editingId) {
            var rec = this.records.find(function(r) { return r.id === self.editingId; });
            if (rec) {
                rec.value = value; rec.timing = timing; rec.dialysis = dialysis;
                rec.date = date; rec.time = time || ''; rec.note = note;
                this.save();
                App.showToast('血糖记录已更新');
            }
            this.cancelEdit();
        } else {
            this.records.push({
                id: 'gl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
                value: value, timing: timing, dialysis: dialysis,
                date: date, time: time || '', note: note,
                createdAt: new Date().toISOString()
            });
            this.save();
            App.showToast('血糖已记录');
        }

        this.clearForm();
        this.setDefaultDateTime();
        this.render();
        this.collapseForm();
    },

    // 编辑：回填表单
    edit(id) {
        var record = this.records.find(function(r) { return r.id === id; });
        if (!record) return;
        this.editingId = id;
        document.getElementById('glValue').value = record.value;
        document.getElementById('glTiming').value = record.timing || 'random';
        var dialysisEl = document.getElementById('glDialysis');
        if (dialysisEl) dialysisEl.checked = !!record.dialysis;
        document.getElementById('glDate').value = record.date;
        document.getElementById('glTime').value = record.time || '';
        var noteEl = document.getElementById('glNote');
        if (noteEl) noteEl.value = record.note || '';

        document.getElementById('glFormTitle').innerHTML =
            '<span class="metric-toggle-icon" id="glFormIcon">▼</span>修改血糖记录';
        document.getElementById('cancelGlEditBtn').classList.remove('hidden');
        this.expandForm();
        var card = document.getElementById('glFormCard');
        if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },

    cancelEdit() {
        this.editingId = null;
        this.clearForm();
        this.setDefaultDateTime();
        document.getElementById('glFormTitle').innerHTML =
            '<span class="metric-toggle-icon" id="glFormIcon">▶</span>记录血糖' +
            '<small class="metric-toggle-tip">点击展开录入</small>';
        document.getElementById('cancelGlEditBtn').classList.add('hidden');
        this.collapseForm();
    },

    clearForm() {
        ['glValue', 'glNote'].forEach(function(id) {
            var el = document.getElementById(id);
            if (el) el.value = '';
        });
        var t = document.getElementById('glTiming');
        if (t) t.value = 'fasting';
        var d = document.getElementById('glDialysis');
        if (d) d.checked = false;
    },

    remove(id) {
        var self = this;
        App.confirmDialog('确定删除这条血糖记录吗？', function() {
            self.records = self.records.filter(function(r) { return r.id !== id; });
            self.save();
            self.render();
            App.showToast('记录已删除');
        });
    },

    // ===== 排序：日期+时间倒序 =====
    sortedRecords() {
        return this.records.slice().sort(function(a, b) {
            var ka = (a.date || '') + ' ' + (a.time || '');
            var kb = (b.date || '') + ' ' + (b.time || '');
            if (ka !== kb) return ka < kb ? 1 : -1;
            return 0;
        });
    },

    fmtDate(dateStr) {
        var thisYear = new Date().getFullYear();
        if (dateStr.indexOf(String(thisYear)) === 0) return dateStr.slice(5).replace('-', '月') + '日';
        return dateStr.replace(/-/g, '/');
    },

    isToday(dateStr) {
        return dateStr === this.todayStr();
    },

    // ===== 渲染 =====
    render() {
        this.renderSummary();
        this.renderList();
        this.renderChart();
    },

    renderSummary() {
        var box = document.getElementById('glSummary');
        if (!box) return;
        var records = this.sortedRecords();
        if (records.length === 0) {
            box.innerHTML = '<p class="bp-empty-summary">还没有血糖记录，点上方「记录血糖」开始</p>';
            return;
        }
        var latest = records[0];
        var level = this.levelOf(latest.value, latest.timing);

        var html = '<div class="bp-summary-latest ' + level.cls + '">' +
            '<div class="bp-summary-val"><b>' + latest.value + '</b><small>mmol/L</small></div>' +
            '<div class="bp-summary-side">' +
                '<span class="bp-level-tag ' + level.cls + '">' + level.name + '</span>' +
                '<span class="gl-summary-timing">' + this.timingName(latest.timing) + '</span>' +
                (latest.dialysis ? '<span class="gl-diax-tag">透析日</span>' : '') +
                '<span class="bp-summary-when">' + (this.isToday(latest.date) ? '今天' : this.fmtDate(latest.date)) + (latest.time ? ' ' + latest.time : '') + '</span>' +
            '</div>' +
        '</div>';

        // 近 7 天平均（按测量时点分组太碎，这里给空腹平均 + 总体区间）
        var since = new Date();
        since.setDate(since.getDate() - 6);
        var p = function(n) { return n < 10 ? '0' + n : '' + n; };
        var sinceStr = since.getFullYear() + '-' + p(since.getMonth() + 1) + '-' + p(since.getDate());
        var recent = records.filter(function(r) { return (r.date || '') >= sinceStr; });
        if (recent.length > 0) {
            var sum = 0, min = 999, max = 0;
            recent.forEach(function(r) {
                sum += r.value;
                min = Math.min(min, r.value);
                max = Math.max(max, r.value);
            });
            var avg = (sum / recent.length).toFixed(1);
            var avgLevel = this.levelOf(avg, 'random');
            html += '<div class="bp-summary-avg">' +
                '<span>近7天平均 <b class="' + avgLevel.cls + '-text">' + avg + '</b> mmol/L</span>' +
                '<span>共 ' + recent.length + ' 次</span>' +
                '<span>范围 ' + min + '–' + max + '</span>' +
            '</div>';
        }
        box.innerHTML = html;
    },

    renderList() {
        var listEl = document.getElementById('glList');
        var countEl = document.getElementById('glCount');
        if (!listEl) return;
        var records = this.sortedRecords();
        if (countEl) countEl.textContent = records.length + ' 条';

        if (records.length === 0) {
            listEl.innerHTML = '<p class="empty-hint">暂无血糖记录</p>';
            return;
        }

        var self = this;
        var groups = [];
        var byDate = {};
        records.forEach(function(r) {
            if (!byDate[r.date]) { byDate[r.date] = []; groups.push(r.date); }
            byDate[r.date].push(r);
        });

        var html = '';
        groups.forEach(function(date) {
            var dayRecs = byDate[date];
            var hasDiax = dayRecs.some(function(r) { return r.dialysis; });
            html += '<div class="bp-day-group">' +
                '<div class="bp-day-head">' +
                    '<span class="bp-day-date">' + (self.isToday(date) ? '今天' : self.fmtDate(date)) + '</span>' +
                    (hasDiax ? '<span class="gl-diax-tag">透析日</span>' : '') +
                    '<span class="bp-day-count">' + dayRecs.length + ' 次</span>' +
                '</div>';
            dayRecs.forEach(function(r) {
                var lv = self.levelOf(r.value, r.timing);
                var noteHtml = r.note ? '<div class="bp-item-note">📝 ' + self.escapeHtml(r.note) + '</div>' : '';
                html += '<div class="bp-item-wrap">' +
                    '<div class="bp-item">' +
                    '<span class="bp-item-time">' + (r.time || '--:--') + '</span>' +
                    '<span class="gl-timing-tag">' + self.timingName(r.timing) + '</span>' +
                    '<span class="bp-item-val gl-item-val"><b>' + r.value + '</b><small>mmol/L</small></span>' +
                    '<span class="bp-level-tag ' + lv.cls + '">' + lv.name + '</span>' +
                    '<span class="bp-item-ops">' +
                        '<button type="button" class="metric-op-btn" onclick="GlucoseManager.edit(\'' + r.id + '\')" aria-label="编辑">✏️</button>' +
                        '<button type="button" class="metric-op-btn" onclick="GlucoseManager.remove(\'' + r.id + '\')" aria-label="删除">🗑️</button>' +
                    '</span>' +
                    '</div>' + noteHtml +
                    '</div>';
            });
            html += '</div>';
        });
        listEl.innerHTML = html;
    },

    renderChart() {
        var canvas = document.getElementById('glChart');
        var wrap = document.getElementById('glChartWrap');
        var emptyEl = document.getElementById('glChartEmpty');
        if (!canvas) return;

        var records = this.sortedRecords().slice(0, this.chartRange).reverse();
        if (records.length < 2) {
            if (wrap) wrap.classList.add('hidden');
            if (emptyEl) emptyEl.classList.remove('hidden');
            if (this.chart) { this.chart.destroy(); this.chart = null; }
            return;
        }
        if (wrap) wrap.classList.remove('hidden');
        if (emptyEl) emptyEl.classList.add('hidden');

        if (this.chart) { this.chart.destroy(); this.chart = null; }

        var self = this;
        var labels = records.map(function(r) {
            var parts = r.date.split('-');
            return parseInt(parts[1], 10) + '/' + parseInt(parts[2], 10) + (r.time ? ' ' + r.time : '');
        });
        var values = records.map(function(r) { return r.value; });
        var pointColors = records.map(function(r) {
            var lv = self.levelOf(r.value, r.timing);
            return lv ? ({ low: '#1565C0', normal: '#43A047', high1: '#FB8C00', high2: '#F4511E', high3: '#E53935' })[lv.key] : '#43A047';
        });

        this.chart = new Chart(canvas.getContext('2d'), {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: '血糖', data: values,
                    borderColor: '#8E24AA', backgroundColor: 'rgba(142,36,170,0.07)',
                    borderWidth: 2, tension: 0.35, fill: true,
                    pointRadius: 4, pointBackgroundColor: pointColors, pointBorderColor: '#fff', pointBorderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: function(ctx) {
                                var i = ctx.dataIndex;
                                var r = records[i];
                                var line = '血糖: ' + ctx.formattedValue + ' mmol/L';
                                if (r) {
                                    line += ' · ' + self.timingName(r.timing);
                                    if (r.dialysis) line += ' · 透析日';
                                }
                                return line;
                            },
                            afterLabel: function(ctx) {
                                var r = records[ctx.dataIndex];
                                var lv = r ? self.levelOf(r.value, r.timing) : null;
                                return lv ? ('判定: ' + lv.name) : '';
                            }
                        }
                    }
                },
                scales: {
                    y: { beginAtZero: false, suggestedMin: 3, suggestedMax: 12, ticks: { font: { size: 10 } }, grid: { color: 'rgba(0,0,0,0.05)' } },
                    x: { ticks: { font: { size: 9 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 6 }, grid: { display: false } }
                }
            }
        });
    },

    escapeHtml(text) {
        var div = document.createElement('div');
        div.textContent = text == null ? '' : String(text);
        return div.innerHTML;
    },

    refresh() {
        this.render();
    }
};

// ========== 功能模块开关（控制可选功能的显隐，不删数据） ==========
var ModuleManager = {
    // 各功能模块：开关 id、导航按钮、页面、初始化后的额外动作
    MODULES: {
        glucose: {
            toggleId: 'moduleGlucoseToggle',
            navId: 'navGlucose',
            pageId: 'tab-glucose',
            storageKey: 'dialysis_module_glucose',
            onEnable: function() {
                if (typeof GlucoseManager !== 'undefined') GlucoseManager.refresh();
            }
        },
        finance: {
            toggleId: 'moduleFinanceToggle',
            // 无独立导航：记账卡片内嵌在任务页，避免底部导航拥挤
            navId: null,
            pageId: 'financeCard',
            storageKey: 'dialysis_module_finance',
            onEnable: function() {
                if (typeof FinanceManager !== 'undefined') FinanceManager.refresh();
            }
        }
    },

    init() {
        var self = this;
        Object.keys(this.MODULES).forEach(function(key) {
            var m = self.MODULES[key];
            var on = self.isEnabled(key);
            self.apply(key, on);
            var toggle = document.getElementById(m.toggleId);
            if (toggle) {
                toggle.checked = on;
                toggle.addEventListener('change', function() {
                    self.setEnabled(key, toggle.checked);
                });
            }
        });
    },

    isEnabled(key) {
        var m = this.MODULES[key];
        if (!m) return false;
        var v = localStorage.getItem(m.storageKey);
        // 默认关闭（没有该可选功能时界面保持原样）
        return v === '1';
    },

    setEnabled(key, on) {
        var m = this.MODULES[key];
        if (!m) return;
        localStorage.setItem(m.storageKey, on ? '1' : '0');
        this.apply(key, on);
        if (on && m.onEnable) m.onEnable();
        if (typeof App !== 'undefined' && App.showToast) {
            App.showToast(on ? '已开启该功能' : '已关闭，入口已隐藏（数据仍保留）');
        }
    },

    apply(key, on) {
        var m = this.MODULES[key];
        if (!m) return;
        var nav = document.getElementById(m.navId);
        var page = document.getElementById(m.pageId);
        var toggle = document.getElementById(m.toggleId);
        if (nav) nav.classList.toggle('hidden', !on);
        if (page) page.style.display = on ? '' : 'none';
        if (toggle) toggle.checked = on;
    }
};
