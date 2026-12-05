// Dịch vụ AI Cloud: Groq (OpenAI-compatible REST API, không chặn region)
// Sử dụng fetch tích hợp sẵn của Node.js, không cần thư viện ngoài

let cachedWorkingModel = '';

function getGroqConfig() {
    const apiKey = String(process.env.GROQ_API_KEY || '').trim();
    const model = String(process.env.GROQ_MODEL || '').trim();
    return { apiKey, model };
}

function isGroqAvailable() {
    const { apiKey } = getGroqConfig();
    return Boolean(apiKey && apiKey.length > 10);
}

function formatMessagesForGroq(systemPrompt, messages) {
    const formatted = [];
    if (systemPrompt) {
        formatted.push({ role: 'system', content: String(systemPrompt) });
    }

    for (const msg of messages) {
        if (!msg || !msg.content) continue;
        if (msg.role === 'system') continue;
        formatted.push({
            role: msg.role === 'assistant' ? 'assistant' : 'user',
            content: String(msg.content)
        });
    }

    return formatted;
}

function isModelUnavailableError(err) {
    return err?.status === 404 || /model_not_found|model_decommissioned|does not exist/i.test(String(err?.message || ''));
}

async function fetchAvailableGroqChatModels(apiKey) {
    try {
        const response = await fetch('https://api.groq.com/openai/v1/models', {
            method: 'GET',
            headers: { Authorization: `Bearer ${apiKey}` },
            signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) return [];

        const data = await response.json();
        const models = Array.isArray(data?.data) ? data.data : [];
        const excludedPattern = /(whisper|tts|guard|orpheus|playai|embed|safeguard|vision-preview)/i;

        return models
            .map(m => String(m?.id || '').trim())
            .filter(id => id && !excludedPattern.test(id))
            .sort((a, b) => {
                const score = id => {
                    if (/llama-3\.3|llama-4/i.test(id)) return 0;
                    if (/llama/i.test(id)) return 1;
                    if (/qwen|gemma/i.test(id)) return 2;
                    return 3;
                };
                return score(a) - score(b);
            });
    } catch {
        return [];
    }
}

async function callGroqEndpoint(apiKey, payload) {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12000)
    });

    if (!response.ok) {
        const errText = await response.text().catch(() => '');
        const error = new Error(`Groq API lỗi HTTP ${response.status}: ${errText.slice(0, 180)}`);
        error.status = response.status;
        throw error;
    }

    const result = await response.json();
    const content = result.choices?.[0]?.message?.content;
    if (!content) {
        throw new Error('Groq không trả về nội dung hợp lệ.');
    }

    let answer = String(content).trim();
    const thinkingEnd = answer.lastIndexOf('</think>');
    if (thinkingEnd >= 0) {
        answer = answer.slice(thinkingEnd + '</think>'.length).trim();
    }
    answer = answer.replace(/\p{Script=Han}/gu, '').replace(/[ \t]{2,}/g, ' ').trim();
    return answer;
}

async function getGroqChatCompletion(systemPrompt, messages) {
    const { apiKey, model } = getGroqConfig();
    if (!apiKey) {
        throw new Error('Chưa cấu hình GROQ_API_KEY trong biến môi trường.');
    }

    const formattedMessages = formatMessagesForGroq(systemPrompt, messages);
    const initialCandidates = [
        model,
        cachedWorkingModel,
        'llama-3.3-70b-versatile',
        'llama-3.1-8b-instant',
        'openai/gpt-oss-20b',
        'qwen/qwen3-32b'
    ].filter((m, i, arr) => m && arr.indexOf(m) === i);

    let lastError = null;
    for (const m of initialCandidates) {
        try {
            const reply = await callGroqEndpoint(apiKey, {
                model: m,
                messages: formattedMessages,
                temperature: 0.4,
                max_tokens: 320
            });
            cachedWorkingModel = m;
            return reply;
        } catch (err) {
            lastError = err;
            if (isModelUnavailableError(err)) {
                continue;
            }
            throw err;
        }
    }

    // Tự động lấy danh sách model đang được key hỗ trợ nếu các model mặc định đều báo không tồn tại
    const discoveredModels = (await fetchAvailableGroqChatModels(apiKey))
        .filter(m => !initialCandidates.includes(m))
        .slice(0, 4);

    for (const m of discoveredModels) {
        try {
            const reply = await callGroqEndpoint(apiKey, {
                model: m,
                messages: formattedMessages,
                temperature: 0.4,
                max_tokens: 320
            });
            cachedWorkingModel = m;
            return reply;
        } catch (err) {
            lastError = err;
            if (isModelUnavailableError(err)) {
                continue;
            }
            throw err;
        }
    }

    throw lastError || new Error('Không thể kết nối Groq API.');
}

module.exports = {
    getGroqChatCompletion,
    isGroqAvailable
};
