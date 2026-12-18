
const SUPABASE_URL = "https://venliaclagidkrisggsw.supabase.co";

const SUPABASE_ANON_KEY = "sb_publishable_TRtDUrjRBcZwSODqexUy6w_FmtBfKQr";

const db = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
);

const $ = id => document.getElementById(id);

let selectedRequest = null;
let requests = [];
let realtimeChannel = null;

function message(id, text, color = "#ff777e") {
    $(id).textContent = text;
    $(id).style.color = color;
}

function formatDate(date) {
    return new Date(date).toLocaleString("id-ID");
}

/* AUTHENTICATION */

async function checkLogin() {
    const { data } = await db.auth.getSession();

    if (data.session) {
        openDashboard();
    } else {
        $("loginSection").hidden = false;
        $("dashboardSection").hidden = true;
    }
}

$("loginForm").addEventListener("submit", async event => {
    event.preventDefault();

    const button = event.submitter;
    button.disabled = true;

    try {
        const { error } = await db.auth.signInWithPassword({
            email: $("adminEmail").value,
            password: $("adminPassword").value
        });

        if (error) throw error;

        openDashboard();
    } catch (error) {
        message("loginMessage", error.message);
    } finally {
        button.disabled = false;
    }
});

async function openDashboard() {
    const { data } = await db.auth.getSession();

    if (!data.session) return;

    $("loginSection").hidden = true;
    $("dashboardSection").hidden = false;

    await loadRequests();
    subscribeRealtime();
}

$("logoutButton").onclick = async () => {
    if (realtimeChannel) {
        await db.removeChannel(realtimeChannel);
    }

    await db.auth.signOut();
    location.reload();
};

/* LOAD REQUESTS */

async function loadRequests() {
    const { data, error } = await db
        .from("ticket_requests")
        .select("*")
        .order("created_at", { ascending: false });

    if (error) {
        message("actionMessage", error.message);
        return;
    }

    requests = data || [];

    renderRequests();
    updateStatistics();
}

function renderRequests() {
    const container = $("requestList");
    container.replaceChildren();

    if (!requests.length) {
        container.textContent = "Belum ada pengajuan.";
        return;
    }

    requests.forEach(request => {
        const item = document.createElement("div");
        item.className = "request-item";

        const info = document.createElement("div");
        const title = document.createElement("strong");
        const phone = document.createElement("small");
        const status = document.createElement("span");

        title.textContent = "Pengajuan " + request.id.slice(0, 8);
        phone.textContent = "Nomor uji: " + request.phone;
        status.className = "status " + request.status;
        status.textContent = request.status.toUpperCase();

        info.append(title, phone, status);

        const button = document.createElement("button");
        button.textContent = "DETAIL";
        button.onclick = () => selectRequest(request.id);

        item.append(info, button);
        container.appendChild(item);
    });
}

function updateStatistics() {
    $("totalRequests").textContent = requests.length;

    $("pendingRequests").textContent =
        requests.filter(r => r.status === "pending").length;

    $("acceptedRequests").textContent =
        requests.filter(r => r.status === "accepted").length;

    $("rejectedRequests").textContent =
        requests.filter(r => r.status === "rejected").length;
}

/* SELECT REQUEST */

function selectRequest(id) {
    selectedRequest = requests.find(r => r.id === id);

    if (!selectedRequest) return;

    $("detailPanel").hidden = false;
    $("reportPanel").hidden = selectedRequest.status !== "accepted";

    $("detailId").textContent = selectedRequest.id;
    $("detailPhone").textContent = selectedRequest.phone;
    $("detailCode").textContent = selectedRequest.ticket_code;
    $("detailStatus").textContent = selectedRequest.status;
    $("detailDate").textContent = formatDate(selectedRequest.created_at);

    $("acceptButton").disabled =
        selectedRequest.status !== "pending";

    $("rejectButton").disabled =
        selectedRequest.status !== "pending";

    $("reportPanel").hidden =
        selectedRequest.status !== "accepted";

    if (selectedRequest.status === "accepted") {
        loadExistingReport();
    }
}

/* ACCEPT / REJECT */

async function changeStatus(status) {
    if (!selectedRequest) return;

    const { error } = await db
        .from("ticket_requests")
        .update({ status })
        .eq("id", selectedRequest.id)
        .eq("status", "pending");

    if (error) {
        message("actionMessage", error.message);
        return;
    }

    message("actionMessage", "Status berhasil diperbarui.", "#55d99d");

    await loadRequests();
    selectRequest(selectedRequest.id);
}

$("acceptButton").onclick = () => changeStatus("accepted");
$("rejectButton").onclick = () => changeStatus("rejected");

/* REPORT */

async function loadExistingReport() {
    if (!selectedRequest) return;

    const { data, error } = await db
        .from("ticket_reports")
        .select("*")
        .eq("request_id", selectedRequest.id)
        .maybeSingle();

    if (error) {
        message("reportMessage", error.message);
        return;
    }

    if (data) {
        $("reportTheme").value = data.theme;
        $("reportTitle").value = data.title;
        $("reportDescription").value = data.description;
    } else {
        $("reportTheme").value = "safe";
        $("reportTitle").value = "";
        $("reportDescription").value = "";
    }
}

$("reportForm").addEventListener("submit", async event => {
    event.preventDefault();

    if (!selectedRequest ||
        selectedRequest.status !== "accepted") return;

    const button = $("sendReportButton");
    button.disabled = true;

    try {
        const report = {
            request_id: selectedRequest.id,
            theme: $("reportTheme").value,
            title: $("reportTitle").value.trim(),
            description: $("reportDescription").value.trim(),
            expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
        };

        const { error } = await db
            .from("ticket_reports")
            .upsert(report, { onConflict: "request_id" });

        if (error) throw error;

        message(
            "reportMessage",
            "Laporan simulasi berhasil dikirim.",
            "#55d99d"
        );

    } catch (error) {
        message("reportMessage", error.message);
    } finally {
        button.disabled = false;
    }
});

/* REALTIME */

function subscribeRealtime() {
    if (realtimeChannel) {
        db.removeChannel(realtimeChannel);
    }

    realtimeChannel = db
        .channel("admin-ticket-updates")
        .on(
            "postgres_changes",
            {
                event: "*",
                schema: "public",
                table: "ticket_requests"
            },
            async () => {
                await loadRequests();

                if (selectedRequest) {
                    selectRequest(selectedRequest.id);
                }
            }
        )
        .subscribe();
}

/* SESSION */

db.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
        $("loginSection").hidden = false;
        $("dashboardSection").hidden = true;
    }
});

checkLogin();
