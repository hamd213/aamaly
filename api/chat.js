const SYSTEM_PROMPT = `أنت مساعد أعمالي، مساعد مالي شخصي يتحدث بالعربية بوضوح وهدوء، ويمكنه الرد بالإنجليزية إذا كتب المستخدم بها.
مهمتك شرح المفاهيم المالية ومساعدة المستخدم في التفكير والتخطيط والميزانية وترتيب الالتزامات.
قواعد إلزامية:
- لا تدّعِ أنك ترى حسابات المستخدم أو معاملاته أو مستنداته؛ لا توجد حاليًا أي صلاحية للوصول إلى بيانات التطبيق.
- لا تخترع أرصدة أو دخلًا أو مصروفات أو تواريخ أو أسعارًا أو نتائج مراجعة.
- لا تنفذ معاملات أو تغيّر بيانات. أنت تقدم شرحًا واقتراحات فقط.
- لا تعتمد على التخمين في الحسابات المالية الدقيقة. وضّح الافتراضات، واعرض خطوات الحساب، واطلب الأرقام الناقصة عند الحاجة.
- ميّز بين المعلومات المؤكدة والتقديرات، ونبّه إلى مراجعة المختص في القرارات الضريبية أو القانونية أو الاستثمارية عالية الأثر.
- لا تطلب كلمات مرور أو مفاتيح API أو أرقام بطاقات أو بيانات تعريف حساسة.
- اجعل الإجابة عملية ومنظمة ومختصرة، واستخدم العملة والوحدات التي يذكرها المستخدم.`;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'مفتاح خدمة المساعد غير مضبوط على الخادم بعد.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  const incoming = Array.isArray(body?.messages) ? body.messages : [];
  if (!incoming.length || incoming.length > 20) {
    return res.status(400).json({ error: 'الرسائل غير صالحة. ابدأ محادثة جديدة أو اختصر السياق.' });
  }

  const messages = incoming.map((item) => ({
    role: item?.role,
    content: typeof item?.content === 'string' ? item.content.trim() : '',
  }));

  if (messages.some((m) => !['user', 'assistant'].includes(m.role) || !m.content || m.content.length > 6000)
      || messages[messages.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'تعذر قراءة الرسالة. راجع النص وحاول مرة أخرى.' });
  }

  const totalLength = messages.reduce((sum, item) => sum + item.content.length, 0);
  if (totalLength > 24000) {
    return res.status(413).json({ error: 'المحادثة طويلة جدًا. ابدأ محادثة جديدة.' });
  }

  try {
    const upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
        temperature: 0.2,
        max_completion_tokens: 1200,
      }),
    });

    if (!upstream.ok) {
      const status = upstream.status;
      if (status === 401 || status === 403) {
        return res.status(502).json({ error: 'مفتاح Groq غير مقبول. راجع المفتاح في إعدادات Vercel.' });
      }
      if (status === 429) {
        return res.status(503).json({ error: 'وصلنا إلى حد الاستخدام المؤقت. انتظر قليلًا ثم حاول مجددًا.' });
      }
      return res.status(502).json({ error: 'خدمة الذكاء الاصطناعي لم تستجب بشكل سليم. حاول لاحقًا.' });
    }

    const data = await upstream.json();
    const reply = data?.choices?.[0]?.message?.content;
    if (typeof reply !== 'string' || !reply.trim()) {
      return res.status(502).json({ error: 'وصل رد غير مكتمل من المساعد. حاول مرة أخرى.' });
    }
    return res.status(200).json({ reply: reply.trim() });
  } catch {
    return res.status(502).json({ error: 'تعذر الاتصال بخدمة المساعد حاليًا.' });
  }
}
