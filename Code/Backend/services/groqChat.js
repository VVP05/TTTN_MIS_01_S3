// Dịch vụ AI Cloud: Groq (OpenAI-compatible REST API, không chặn region)
// Sử dụng fetch tích hợp sẵn của Node.js, không cần thư viện ngoài

function getGroqConfig() {
    const apiKey = String(process.env.GROQ_API_KEY || '').trim();
    const model = String(process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim();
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
    const candidateModels = [
        model,
        'llama-3.3-70b-versatile',
        'llama-3.1-8b-instant'
    ].filter((m, i, arr) => m && arr.indexOf(m) === i);

    let lastError = null;
    for (const m of candidateModels) {
        try {
            return await callGroqEndpoint(apiKey, {
                model: m,
                messages: formattedMessages,
                temperature: 0.4,
                max_tokens: 320
            });
        } catch (err) {
            lastError = err;
            if (err.status === 404) {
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
