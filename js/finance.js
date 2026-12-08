// ========== 透析费用记账模块（可选功能，默认关闭） ==========
// 记录每次透析所交费用（日期 + 金额 + 备注），自动统计本月 / 本年支出
var FinanceManager = {
    STORAGE_KEY: 'dialysis_fees',
    fees: [],
    editingId: null,

    init() {
        this.load();
        this.bindEvents();
        this.setDefaultDate();
        this.render();
    },

    // 读取本地数据
    load() {
        try {
            var data = localStorage.getItem(this.STORAGE_KEY);
            var arr = data ? JSON.parse(data) : [];
            this.fees = Array.isArray(arr) ? arr : [];
        } catch (e) {
            this.fees = [];
        }
    },

    save() {
        localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.fees));
    },

    // 日期默认今天
    setDefaultDate() {
        var el = document.getElementById('feeDate');
        if (el && !el.value) el.value = this.todayStr();
    },

    todayStr() {
        var d = new Date();
        var m = String(d.getMonth() + 1).padStart(2, '0');
        var day = String(d.getDate()).padStart(2, '0');
        return d.getFullYear() + '-' + m + '-' + day;
    },

    bindEvents() {
        var self = this;
        var form = document.getElementById('feeForm');
        if (form) {
            form.addEventListener('submit', function(e) {
                e.preventDefault();
                self.submit();
            });
        }
        var cancelBtn = document.getElementById('feeCancelEdit');
        if (cancelBtn) {
            cancelBtn.addEventListener('click', function() { self.cancelEdit(); });
        }
    },

    // 新增 / 更新一笔费用
    submit() {
        var dateEl = document.getElementById('feeDate');
        var amountEl = document.getElementById('feeAmount');
        var noteEl = document.getElementById('feeNote');
        var date = (dateEl.value || '').trim();
        var amount = parseFloat(amountEl.value);
        var note = (noteEl.value || '').trim();

        if (!date) {
            if (App && App.showToast) App.showToast('请选择透析日期');
            return;
        }
        if (isNaN(amount) || amount <= 0) {
            if (App && App.showToast) App.showToast('请输入有效金额（大于 0）');
            return;
        }
        // 金额保留两位
        amount = Math.round(amount * 100) / 100;

        if (this.editingId) {
            var editId = this.editingId;
            var item = this.fees.find(function(f) { return f.id === editId; });
            if (item) {
                item.date = date;
                item.amount = amount;
                item.note = note;
            }
            this.editingId = null;
            if (App && App.showToast) App.showToast('已修改');
        } else {
            this.fees.push({
                id: Date.now().toString() + Math.random().toString(36).slice(2, 6),
                date: date,
                amount: amount,
                note: note,
                createdAt: new Date().toISOString()
            });
            if (App && App.showToast) App.showToast('已记录 ¥' + this.formatMoney(amount));
        }

        this.save();
        amountEl.value = '';
        noteEl.value = '';
        this.setDefaultDate();
        this.updateSubmitMode();
        this.render();
    },

    // 进入编辑模式
    edit(id) {
        var item = this.fees.find(function(f) { return f.id === id; });
        if (!item) return;
        this.editingId = id;
        document.getElementById('feeDate').value = item.date;
        document.getElementById('feeAmount').value = item.amount;
        document.getElementById('feeNote').value = item.note || '';
        this.updateSubmitMode();
        // 滚动到表单
        var form = document.getElementById('feeForm');
        if (form) form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },

    cancelEdit() {
        this.editingId = null;
        document.getElementById('feeAmount').value = '';
        document.getElementById('feeNote').value = '';
        this.setDefaultDate();
        this.updateSubmitMode();
    },

    updateSubmitMode() {
        var btn = document.getElementById('feeSubmitBtn');
        var cancel = document.getElementById('feeCancelEdit');
        if (btn) btn.textContent = this.editingId ? '保存修改' : '记一笔';
        if (cancel) cancel.classList.toggle('hidden', !this.editingId);
    },

    // 删除一笔
    remove(id) {
        var self = this;
        App.confirmDialog('确定删除这笔费用记录吗？', function() {
            self.fees = self.fees.filter(function(f) { return f.id !== id; });
            if (self.editingId === id) self.cancelEdit();
            self.save();
            self.render();
            if (App && App.showToast) App.showToast('已删除');
        });
    },

    // ===== 统计 =====
    // 返回 { monthTotal, yearTotal, allTotal, monthCount, yearCount }
    calcStats() {
        var now = new Date();
        var curMonth = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
        var curYear = String(now.getFullYear());
        var monthTotal = 0, yearTotal = 0, allTotal = 0;
        var monthCount = 0, yearCount = 0;
        this.fees.forEach(function(f) {
            var amt = Number(f.amount) || 0;
            var d = String(f.date || '');
            allTotal += amt;
            if (d.indexOf(curMonth) === 0) { monthTotal += amt; monthCount++; }
            if (d.indexOf(curYear) === 0) { yearTotal += amt; yearCount++; }
        });
        return {
            monthTotal: Math.round(monthTotal * 100) / 100,
            yearTotal: Math.round(yearTotal * 100) / 100,
            allTotal: Math.round(allTotal * 100) / 100,
            monthCount: monthCount,
            yearCount: yearCount,
            curYear: curYear,
            curMonth: curMonth
        };
    },

    formatMoney(n) {
        return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    },

    escapeHtml(s) {
        var div = document.createElement('div');
        div.textContent = s || '';
        return div.innerHTML;
    },

    // ===== 渲染 =====
    render() {
        this.renderSummary();
        this.renderList();
    },

    renderSummary() {
        var s = this.calcStats();
        var monthEl = document.getElementById('feeMonthTotal');
        var yearEl = document.getElementById('feeYearTotal');
        var monthSub = document.getElementById('feeMonthSub');
        var yearSub = document.getElementById('feeYearSub');
        if (monthEl) monthEl.textContent = '¥' + this.formatMoney(s.monthTotal);
        if (yearEl) yearEl.textContent = '¥' + this.formatMoney(s.yearTotal);
        if (monthSub) monthSub.textContent = s.curMonth.replace('-', ' 年 ') + ' 月 · ' + s.monthCount + ' 笔';
        if (yearSub) yearSub.textContent = s.curYear + ' 年 · ' + s.yearCount + ' 笔';
    },

    renderList() {
        var list = document.getElementById('feeList');
        if (!list) return;
        if (!this.fees.length) {
            list.innerHTML = '<p class="empty-hint">暂无费用记录，点上方「记一笔」开始</p>';
            return;
        }

        // 按年月分组，倒序（最近的在前）
        var groups = {};
        this.fees.forEach(function(f) {
            var key = String(f.date || '').slice(0, 7) || '未填日期';
            if (!groups[key]) groups[key] = [];
            groups[key].push(f);
        });
        var keys = Object.keys(groups).sort().reverse();

        var html = '';
        var self = this;
        keys.forEach(function(key) {
            var items = groups[key].slice().sort(function(a, b) {
                return String(b.date).localeCompare(String(a.date));
            });
            var sub = items.reduce(function(sum, f) { return sum + (Number(f.amount) || 0); }, 0);
            sub = Math.round(sub * 100) / 100;
            var label = key;
            if (key !== '未填日期') {
                var parts = key.split('-');
                label = parts[0] + ' 年 ' + Number(parts[1]) + ' 月';
            }
            html += '<div class="fee-month-group">';
            html += '<div class="fee-month-head"><span>' + label + '</span><b>小计 ¥' + self.formatMoney(sub) + '</b></div>';
            items.forEach(function(f) {
                html += '<div class="fee-item" data-id="' + f.id + '">';
                html += '<div class="fee-item-main" onclick="FinanceManager.edit(\'' + f.id + '\')">';
                html += '<div class="fee-item-date">' + self.escapeHtml(f.date) + '</div>';
                html += '<div class="fee-item-note">' + (f.note ? self.escapeHtml(f.note) : '透析费用') + '</div>';
                html += '</div>';
                html += '<div class="fee-item-amount">¥' + self.formatMoney(f.amount) + '</div>';
                html += '<button type="button" class="fee-item-del" onclick="FinanceManager.remove(\'' + f.id + '\')" aria-label="删除">×</button>';
                html += '</div>';
            });
            html += '</div>';
        });
        list.innerHTML = html;
    },

    // 供模块开关开启时调用
    refresh() {
        this.load();
        this.setDefaultDate();
        this.render();
    }
};
