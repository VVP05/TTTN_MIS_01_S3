document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("#pendingTopicsBadge, #pendingBadgeCount").forEach(badge => badge.remove());

    const sidebar = document.querySelector(".sidebar");
    if (!sidebar) return;

    const collapsibleGroups = new Map([
        ["QUẢN LÝ NGƯỜI DÙNG", "users"],
        ["QUẢN LÝ NGHIỆP VỤ", "workflows"]
    ]);

    sidebar.querySelectorAll(".menu-heading").forEach(heading => {
        const label = heading.textContent.trim().replace(/\s+/g, " ").toLocaleUpperCase("vi-VN");
        const groupKey = collapsibleGroups.get(label);
        const menu = heading.nextElementSibling;
        if (!groupKey || !menu?.matches(".menu-list")) return;

        const menuId = `admin-menu-group-${groupKey}`;
        const storageKey = `adminSidebarGroup:${groupKey}`;
        const isCurrentGroup = Boolean(menu.querySelector(".menu-item.active"));
        const isExpanded = isCurrentGroup || localStorage.getItem(storageKey) === "true";

        menu.id = menuId;
        menu.classList.add("admin-nav-group-panel");
        menu.hidden = !isExpanded;

        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "menu-heading admin-menu-heading-toggle";
        toggle.setAttribute("aria-controls", menuId);
        toggle.setAttribute("aria-expanded", String(isExpanded));

        const labelElement = document.createElement("span");
        labelElement.textContent = heading.textContent.trim();
        const chevron = document.createElement("span");
        chevron.className = "admin-menu-chevron";
        chevron.setAttribute("aria-hidden", "true");
        toggle.append(labelElement, chevron);

        toggle.addEventListener("click", () => {
            const expanded = toggle.getAttribute("aria-expanded") !== "true";
            toggle.setAttribute("aria-expanded", String(expanded));
            menu.hidden = !expanded;
            localStorage.setItem(storageKey, String(expanded));
        });

        heading.replaceWith(toggle);
    });

    const layout = document.querySelector(".app-layout, .app-container");
    const toggleButton = layout?.querySelector(".btn-toggle-sidebar");
    if (layout && toggleButton) {
        const mobileQuery = window.matchMedia("(max-width: 1024px)");
        const backdrop = document.createElement("button");
        backdrop.type = "button";
        backdrop.className = "sidebar-backdrop";
        backdrop.setAttribute("aria-label", "Đóng menu");
        backdrop.hidden = true;
        document.body.appendChild(backdrop);

        const setOpen = isOpen => {
            layout.classList.toggle("sidebar-open", isOpen);
            backdrop.hidden = !isOpen;
            backdrop.classList.toggle("is-visible", isOpen);
            toggleButton.setAttribute("aria-expanded", String(isOpen));
        };

        toggleButton.setAttribute("aria-expanded", "false");
        toggleButton.setAttribute("aria-label", "Mở menu");
        toggleButton.addEventListener("click", () => {
            if (mobileQuery.matches) setOpen(!layout.classList.contains("sidebar-open"));
        });
        backdrop.addEventListener("click", () => setOpen(false));
        sidebar.addEventListener("click", event => {
            if (mobileQuery.matches && event.target.closest("a")) setOpen(false);
        });
        const closeOnDesktop = () => {
            if (!mobileQuery.matches) setOpen(false);
        };
        if (mobileQuery.addEventListener) {
            mobileQuery.addEventListener("change", closeOnDesktop);
        } else {
            mobileQuery.addListener(closeOnDesktop);
        }
    }

    // =========================================================================
    // XỬ LÝ ĐỒNG BỘ MODAL ĐĂNG XUẤT CHO TOÀN BỘ TRANG ADMIN
    // =========================================================================
    const logoutModal = document.getElementById("logoutModal");
    const openLogoutBtns = document.querySelectorAll("#logoutBtn, #openLogoutBtn");
    const cancelLogoutBtns = document.querySelectorAll("#cancelLogoutBtn, #cancelLogout, .btn-cancel");
    const confirmLogoutBtns = document.querySelectorAll("#confirmLogoutBtn, #confirmLogout, .btn-confirm");

    openLogoutBtns.forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            if (logoutModal) logoutModal.style.display = "flex";
        });
    });

    cancelLogoutBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            if (logoutModal) logoutModal.style.display = "none";
        });
    });

    confirmLogoutBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            if (typeof window.logoutSession === "function") window.logoutSession();
            localStorage.clear();
            sessionStorage.clear();
            window.location.href = "../auth/index.html";
        });
    });

    if (logoutModal) {
        logoutModal.addEventListener("click", (e) => {
            if (e.target === logoutModal) logoutModal.style.display = "none";
        });
    }

    // =========================================================================
    // CHẤM ĐỎ THÔNG BÁO NHÓM CHƯA PHÂN CÔNG GVHD TRÊN SIDEBAR
    // =========================================================================
    const teamLinks = Array.from(document.querySelectorAll('.menu-item a')).filter(a => {
        const href = a.getAttribute('href') || '';
        return href.includes('admin-teams') || href.includes('/admin/teams');
    });
    const workflowsGroupPanel = document.getElementById("admin-menu-group-workflows");
    const workflowsToggle = workflowsGroupPanel
        ? document.querySelector('.admin-menu-heading-toggle[aria-controls="admin-menu-group-workflows"]')
        : null;

    let isCheckingUnassigned = false;
    async function refreshAdminUnassignedAlert() {
        if (document.hidden || isCheckingUnassigned || !teamLinks.length) return;

        isCheckingUnassigned = true;
        try {
            const response = await window.apiFetch(
                `${window.APP_CONFIG.API_BASE_URL}/api/topics/admin/unassigned-count`
            );
            // Nếu không phải admin hoặc chưa đăng nhập thì API sẽ trả 401/403, bỏ qua
            if (!response.ok) return;

            const result = await response.json();
            const count = Number(result?.count) || 0;
            const hasUnassigned = Boolean(result?.hasUnassigned && count > 0);
            const badgeText = count > 99 ? "99+" : String(count);

            teamLinks.forEach(link => {
                link.classList.toggle("has-unassigned-alert", hasUnassigned);
                if (hasUnassigned) {
                    link.setAttribute("data-unassigned-count", badgeText);
                    link.title = `Có ${count} nhóm chưa phân công GVHD`;
                } else {
                    link.removeAttribute("data-unassigned-count");
                    link.removeAttribute("title");
                }
            });

            if (workflowsToggle) {
                const showOnGroupToggle = hasUnassigned && workflowsToggle.getAttribute("aria-expanded") !== "true";
                workflowsToggle.classList.toggle("has-unassigned-alert", showOnGroupToggle);
                if (showOnGroupToggle) {
                    workflowsToggle.setAttribute("data-unassigned-count", badgeText);
                } else {
                    workflowsToggle.removeAttribute("data-unassigned-count");
                }
            }
        } catch (error) {
            console.warn("Không thể kiểm tra nhóm chưa phân công GVHD:", error.message);
        } finally {
            isCheckingUnassigned = false;
        }
    }

    refreshAdminUnassignedAlert();
    window.setInterval(refreshAdminUnassignedAlert, 5000);
    window.addEventListener("focus", refreshAdminUnassignedAlert);
    document.addEventListener("visibilitychange", refreshAdminUnassignedAlert);
    if (workflowsToggle) {
        workflowsToggle.addEventListener("click", refreshAdminUnassignedAlert);
    }

    // =========================================================================
    // HIỂN THỊ HỌC KỲ ĐANG MỞ (CHỈ ĐỌC) TRÊN CÁC TRANG QUẢN TRỊ DÙNG CHUNG
    // =========================================================================
    const activeSemesterBadge = document.getElementById("activeSemesterBadge");
    if (activeSemesterBadge && window.APP_CONFIG?.API_BASE_URL && typeof window.apiFetch === "function") {
        (async () => {
            try {
                const res = await window.apiFetch(`${window.APP_CONFIG.API_BASE_URL}/api/semesters`);
                if (!res.ok) return;
                const payload = await res.json();
                const list = Array.isArray(payload) ? payload : (payload?.data || []);
                const active = list.find(s => s?.is_active || s?.isActive) || list[0];
                activeSemesterBadge.textContent = active?.name || "Chưa có học kỳ";
            } catch {
                activeSemesterBadge.textContent = "Học kỳ hiện tại";
            }
        })();
    }
});