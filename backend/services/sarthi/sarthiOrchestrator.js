const { sanitizeScreenContext } = require('./sarthiScreenContextService');
const { interpretVisualScreenElements } = require('./visualContextService');
const { getOrCreateSarthiSession, appendSarthiTurns } = require('./sarthiContextService');
const { executeAuthorizedTool, getToolByName } = require('./sarthiToolRegistry');
const { createPendingConfirmation, consumePendingConfirmation } = require('./sarthiConfirmationService');
const { validateAndBuildUiAction } = require('./sarthiUIActionService');
const { planSarthiAction, synthesizeConversationalReply, toFeminineVoiceHindi } = require('./groqAgentService');
const { toNaturalVoiceText } = require('../tutor/groqTutorService');
const { translateSingleGoogle } = require('../translation/googleTranslateService');

function formatVerifiedToolSummary(toolName, res, plan) {
  if (!res) return plan.response_text;
  const lang = plan.language || 'en';
  if (res.explanation) return res.explanation;

  if (toolName === 'open_skill_lab_workspace') {
    const studioName = res.studio === 'finance' ? 'Finance Studio' : 'Coding Studio';
    if (res.pathTitle) {
      if (lang === 'hi') {
        return `बिल्कुल! मैंने आपके लिए Skill Lab के अंदर ${studioName} खोलकर "${res.pathTitle}" पाथ चुन लिया है (लेवल: ${res.currentLevel || 'beginner'})। आप चाहें तो अभी पहला पाठ शुरू कर सकते हैं या IDE में कोड अभ्यास कर सकते हैं — बताइए क्या मदद करूँ?`;
      }
      if (lang === 'hinglish') {
        return `Ji bilkul! Maine Skill Lab ke andar ${studioName} kholkar "${res.pathTitle}" path open kar diya hai (Level: ${res.currentLevel || 'beginner'}). Aap Lesson 1 start kar sakte hain ya IDE mein code likh sakte hain — batayiye aage kaise help karoon?`;
      }
      return `I've jumped straight into ${studioName} inside Skill Lab and opened the "${res.pathTitle}" track for you (you're currently at ${res.currentLevel || 'beginner'} level). Take a look at the modules — would you like me to open the first lesson into the editor, or walk you through what to practise first?`;
    }
    if (lang === 'hi') {
      return `बिल्कुल! मैंने आपके लिए Skill Lab में ${studioName} खोल दिया है। अभी आपका स्तर "${res.currentLevel || 'beginner'}" है${res.recommendedNextTitle ? ` और आगे "${res.recommendedNextTitle}" करने की सलाह है` : ''}। बताइए आप किस भाषा या विषय से शुरू करना चाहेंगे?`;
    }
    if (lang === 'hinglish') {
      return `Ji bilkul! Maine Skill Lab ke andar ${studioName} open kar diya hai! Aapka current level "${res.currentLevel || 'beginner'}" hai${res.recommendedNextTitle ? ` aur recommended next topic "${res.recommendedNextTitle}" hai` : ''}. Aap Java, Python, C ya Web mein se kaunsa open karna chahenge?`;
    }
    return `Here you go — I've opened ${studioName} inside Skill Lab for you! Your current level is ${res.currentLevel || 'beginner'}${res.recommendedNextTitle ? `, and your recommended next step is "${res.recommendedNextTitle}"` : ''}. Which language or module would you like to dive into — for example Java, Python, C, or Web Development?`;
  }

  if (toolName === 'open_student_chapter') {
    if (res.subtopicTitle) {
      if (lang === 'hi') {
        return `बिल्कुल! मैंने "${res.chapterTitle}" (${res.completedSubtopics}/${res.totalSubtopics} पूरे) खोलकर सीधे आपका चालू उप-विषय "${res.subtopicTitle}" लगा दिया है। आप आराम से पढ़िए — कोई भी लाइन या फ़ॉर्मूला समझ न आए तो बस पूछ लीजिए!`;
      }
      if (lang === 'hinglish') {
        return `Bilkul! Maine "${res.chapterTitle}" (${res.completedSubtopics}/${res.totalSubtopics} done) open karke seedha aapka ongoing topic "${res.subtopicTitle}" khol diya hai. Aap padhna shuru kijiye — kuch bhi samajhna ho ya quiz lena ho toh batayiye!`;
      }
      return `Right away! I opened "${res.chapterTitle}" (${res.completedSubtopics} of ${res.totalSubtopics} subtopics completed so far) and took you straight into your ongoing subtopic, "${res.subtopicTitle}". Go ahead and read through it — if anything feels tricky or you want me to explain a part more simply, just ask!`;
    }
    if (lang === 'hi') {
      return `मैंने आपके लिए "${res.chapterTitle}" (${res.completedSubtopics}/${res.totalSubtopics} उप-विषय पूरे) खोल दिया है। बताइए, क्या मैं इसका अगला चालू उप-विषय भी सीधे खोल दूँ?`;
    }
    if (lang === 'hinglish') {
      return `Maine "${res.chapterTitle}" open kar diya hai (${res.completedSubtopics}/${res.totalSubtopics} topics complete hain). Kya main iska agla ongoing topic bhi khol doon?`;
    }
    return `I've opened "${res.chapterTitle}" for you in Continue Learning (${res.completedSubtopics} of ${res.totalSubtopics} subtopics completed). Would you like me to jump straight into the next unfinished subtopic, or look over the chapter summary first?`;
  }

  if (toolName === 'navigate_portal_section') {
    const secName = res.friendlySection || res.navigatedSection || 'that section';
    if (lang === 'hi') return `जी हाँ, मैंने "${secName}" खोल दिया है। बताइए यहाँ मैं आपकी किस तरह मदद करूँ?`;
    if (lang === 'hinglish') return `Ji bilkul! Maine aapke liye "${secName}" khol diya hai. Batayiye yahan aage kya karoon?`;
    return `Here we are — I've switched over to ${secName} for you. Take a look around, and let me know what you'd like to do or explore here!`;
  }

  if (toolName === 'interact_with_screen_control') {
    const lbl = res.interactedLabel || 'that option';
    if (lang === 'hi') return `जी हाँ, मैंने "${lbl}" चुन लिया है। आगे आप क्या करना चाहेंगे?`;
    if (lang === 'hinglish') return `Ji, maine "${lbl}" select kar diya hai. Aage bataiye kya madad karoon?`;
    return `All set — I clicked "${lbl}" for you! Take a look at the updated view and tell me what you'd like to do next.`;
  }

  if (toolName === 'route_subject_doubt_to_tutor') {
    if (lang === 'hi') return `बहुत बढ़िया सवाल है! मैंने आपका Personal AI Tutor खोलकर यह प्रश्न खुद भेज दिया है — आपका स्टेप-बाई-स्टेप उत्तर अभी स्क्रीन पर आ रहा है।`;
    if (lang === 'hinglish') return `Bahut accha sawal hai! Maine Personal AI Tutor kholkar aapka question automatically send kar diya hai — step-by-step explanation abhi load ho rahi hai.`;
    return `That's a thoughtful question! I've switched over to your Personal AI Tutor and submitted your question automatically so it can walk you through a tailored, step-by-step answer right now. Let me know once you've read it or if you want to jump back!`;
  }

  if (toolName === 'control_digital_lab_experiment' && res.openedExperimentTitle) {
    const others = (res.otherAvailableLabs || []).slice(0, 2);
    const altNote = others.length ? ` (If you'd prefer, we also have ${others.join(' or ')} available whenever you want to switch.)` : '';
    if (lang === 'hi') return `बिल्कुल! मैंने आपके लिए "${res.openedExperimentTitle}" डिजिटल लैब प्रयोग खोल दिया है (चरण: ${res.currentStage})।${altNote} बताइए क्या हम उपकरण की पहचान और बेंच सेटअप साथ में शुरू करें?`;
    if (lang === 'hinglish') return `Ji bilkul! Maine aapke liye "${res.openedExperimentTitle}" experiment khol diya hai (Stage: ${res.currentStage}).${altNote} Batayiye, apparatus aur wiring mein koi madad chahiye?`;
    return `Sure thing! I've launched "${res.openedExperimentTitle}" in the Digital Laboratory for you — you're currently on the "${res.currentStage}" stage.${altNote} Would you like me to explain the apparatus or guide you through the next step?`;
  }

  if (toolName === 'get_student_cnv_profile_summary') {
    if (!res.completed) {
      if (lang === 'hi') return `आपकी Stage 1 लर्निंग प्रोफ़ाइल अभी पूरी नहीं हुई है। आप चाहें तो मैं Stage 1 मूल्यांकन खोल दूँ ताकि हम आपके पढ़ने के तरीके के हिसाब से पाठ सेट कर सकें?`;
      if (lang === 'hinglish') return `Aapki Stage 1 learning profile abhi complete nahi hui hai. Chahein toh main abhi Stage 1 tab khol doon?`;
      return `It looks like your Stage 1 Universal Learning Profile isn't finished yet! Completing those short activities helps SAARTH tailor every lesson, lab, and AI Tutor reply to how you learn best. Would you like me to open the Stage 1 Assessment tab now?`;
    }
    const mod = res.preferredModality ? `you tend to learn best with **${res.preferredModality}**` : 'we have your learning style preferences mapped out';
    const notes = (res.studyStyleNotes || []).slice(0, 2).join(' ');
    const sups = (res.prioritySupports || []).map((s) => s.name).join(', ');
    const strengths = (res.strongAreas || []).map((s) => s.name).join(', ');
    if (lang === 'hi') {
      return `आपकी Stage 1 लर्निंग प्रोफ़ाइल तैयार है${res.grade ? ` (${res.grade})` : ''}!\n- **प्रमुख सहायता क्षेत्र:** ${sups || 'संतुलित प्रगति'}\n- **मजबूत पक्ष:** ${strengths || 'सुसंगत प्रदर्शन'}\n- **कैसे काम करता है:** आपकी इसी प्रोफ़ाइल के आधार पर SAARTH हर अध्याय, डिजिटल लैब और AI Tutor के उत्तर को आपकी सीखने की गति और शैली के अनुसार ढालता है।\n\nक्या आप चाहेंगे कि मैं इसी आधार पर आपका अगला पाठ या लैब खोलूँ?`;
    }
    if (lang === 'hinglish') {
      return `Aapki Stage 1 learning profile ready hai${res.grade ? ` (${res.grade})` : ''}!\n- **Extra Support Areas:** ${sups || 'Balanced'}\n- **Strong Areas:** ${strengths || 'Consistent progress'}\n- **Kaise kaam karta hai:** Isi profile ke hisaab se SAARTH aapke chapters, Digital Lab aur AI Tutor explanations ko aapki learning style ke mutabik adjust karta hai.\n\nBatayiye, ab kaunsa chapter ya lab kholoon?`;
    }
    return `Here is your Stage 1 Learning Profile${res.grade ? ` (${res.grade})` : ''}:\n- **Preferred style:** ${res.preferredModality || 'Guided step-by-step explanations'}\n- **Areas where step-by-step support helps most:** ${sups || 'Balanced across dimensions'}\n- **Strongest areas:** ${strengths || 'Consistent engagement'}\n\nSAARTHA uses this profile behind the scenes to adapt your chapter formats, Digital Lab pacing, Skill Lab hints, and AI Tutor style. Would you like me to open an ongoing chapter or a matching lab?`;
  }

  if (res.summary) return res.summary;
  if (toolName === 'get_teacher_class_support_analytics') {
    const need = res.studentsNeedingSupport || [];
    if (!need.length) return `Good news — all ${res.totalStudents || 0} enrolled students in your class have completed Stage 1 and active quizzes cleanly! Let me know if you want to review individual profiles or assign a Digital Lab.`;
    return `I reviewed your class progress: ${need.length} of ${res.totalStudents} student(s) may benefit from extra check-ins — ${need.map((s) => `${s.fullName} (${s.criteriaEvidence.join(', ')})`).join('; ')}. Would you like me to open one of their learning profiles or assign a lab for practice?`;
  }
  if (toolName === 'get_student_learning_summary') {
    const pendingChaps = (res.chapters || []).filter((c) => c.completedSubtopics < c.subtopicsTotal);
    const chaps = (res.chapters || []).map((c) => `"${c.title}" (${c.completedSubtopics}/${c.subtopicsTotal} subtopics done)`).join(', ');
    return `You're currently enrolled in ${res.classes?.join(', ') || 'independent study'}. Here's where you stand: ${chaps || 'no chapters assigned yet'}${pendingChaps.length ? ` — so you have ${pendingChaps.length} active chapter(s) still in progress` : ''}. Would you like me to jump right into your ongoing chapter and subtopic?`;
  }
  if (toolName === 'inspect_chapter_subtopics') {
    return `"${res.title}" covers these subtopics: ${(res.subtopics || []).map((s) => `${s.index}. ${s.title}`).join(', ')}. Would you like me to open one of them for you?`;
  }
  if (toolName === 'get_approved_child_progress') {
    return `Here is an update on ${res.childName}${res.grade ? ` (${res.grade})` : ''}: their Stage 1 learning profile is ${res.stage1Status}, and they've completed ${res.labsCompleted} Digital Lab(s) so far. Would you like to check anything else about their study style or activities?`;
  }
  if (toolName === 'get_institution_overview_reports') {
    return `Here's a quick snapshot for ${res.institutionName} (${res.institutionCode}): you have ${res.classes?.length || 0} class(es), ${res.teachersCount} active teacher(s), ${res.studentsCount} student(s), and ${res.resourcesCount} published learning resource(s). Would you like me to create a new class or check anything else?`;
  }
  return plan.response_text;
}

function buildMultiStepReply(stepResults, plan) {
  const parts = [];
  for (const sr of stepResults) {
    const piece = formatVerifiedToolSummary(sr.toolName, sr.result, plan);
    if (piece && !parts.includes(piece)) {
      parts.push(piece);
    }
  }
  if (parts.length === 0) return plan.response_text;
  if (parts.length === 1) return parts[0];
  // Merge conversational multi-step parts smoothly without duplicating trailing prompts
  const cleaned = parts.map((p, idx) => (idx < parts.length - 1 ? p.replace(/\s*(Would you like|What would you|Let me know|Feel free|Batayiye|बताइए)[^.?!]*[?!.]?\s*$/i, '').trim() : p));
  return cleaned.filter(Boolean).join(' ');
}

/**
 * Executes an agentic message turn:
 * Screen context sync -> visual context -> LLM/deterministic multi-step planning ->
 * RBAC tool execution (or Category 3 confirmation gate) -> verified conversational response.
 */
async function processSarthiMessage({
  user,
  activeRole,
  message,
  rawScreenContext = null,
  imageDataUrl = null,
  explicitLanguage = 'auto',
  allowExternalApi = true
}) {
  const sessionDoc = await getOrCreateSarthiSession({ userId: user._id, activeRole });
  if (rawScreenContext && typeof rawScreenContext === 'object') {
    sessionDoc.screenSnapshot = sanitizeScreenContext(rawScreenContext, activeRole);
    sessionDoc.screenUpdatedAt = new Date();
  }
  const screenSnapshot = sessionDoc.screenSnapshot || sanitizeScreenContext({}, activeRole);

  const visualSummary = await interpretVisualScreenElements({
    screenSnapshot,
    imageDataUrl,
    question: message,
    allowExternalApi
  });

  const plan = await planSarthiAction({
    userMessage: message,
    user,
    activeRole,
    screenSnapshot,
    visualSummary,
    recentTurns: sessionDoc.turns,
    preferredLanguage: explicitLanguage || 'en',
    allowExternalApi
  });

  if (plan.needs_clarification) {
    const clarMsg = plan.clarification_question || plan.response_text;
    await appendSarthiTurns(sessionDoc, [
      { role: 'user', text: message, language: plan.language },
      { role: 'assistant', text: clarMsg, language: plan.language }
    ]);
    return {
      sessionId: sessionDoc.sessionId,
      status: 'needs_clarification',
      intent: plan.intent,
      language: plan.language,
      responseText: clarMsg,
      spokenText: toNaturalVoiceText(clarMsg),
      uiActions: [],
      confirmation: null
    };
  }

  // Normalize ordered execution pipeline (supports both single selected_tool and multi-step plan.steps[])
  const plannedSteps = Array.isArray(plan.steps) && plan.steps.length > 0
    ? plan.steps.slice(0, 4).filter((s) => s && s.toolName && getToolByName(s.toolName))
    : (plan.selected_tool && getToolByName(plan.selected_tool)
        ? [{ toolName: plan.selected_tool, args: plan.tool_args || {} }]
        : []);

  const stepResults = [];
  const uiActions = [];

  if (plannedSteps.length > 0) {
    for (const step of plannedSteps) {
      const toolResult = await executeAuthorizedTool({
        toolName: step.toolName,
        args: step.args || {},
        user,
        activeRole,
        screenSnapshot,
        confirmed: false,
        allowExternalApi,
        language: plan.language
      });

      if (toolResult?.requiresConfirmation) {
        const pending = await createPendingConfirmation({
          sessionDoc,
          toolName: step.toolName,
          args: toolResult.args || step.args || {},
          uiAction: toolResult.uiAction || null,
          previewTitle: toolResult.previewTitle,
          impactSummary: toolResult.impactSummary,
          activeRole
        });
        await appendSarthiTurns(sessionDoc, [
          { role: 'user', text: message, language: plan.language },
          { role: 'assistant', text: `Confirmation requested: ${pending.previewTitle}`, language: plan.language, toolName: step.toolName }
        ]);
        return {
          sessionId: sessionDoc.sessionId,
          status: 'awaiting_confirmation',
          intent: plan.intent,
          language: plan.language,
          responseText: `${pending.previewTitle}. ${pending.impactSummary} Whenever you're ready, just tap Confirm below!`,
          spokenText: toNaturalVoiceText(`${pending.previewTitle}. Should I go ahead?`),
          uiActions,
          confirmation: pending
        };
      }

      stepResults.push({ toolName: step.toolName, result: toolResult });
      if (Array.isArray(toolResult?.uiActions)) {
        uiActions.push(...toolResult.uiActions);
      }
    }
  } else if (plan.ui_action) {
    const validatedUi = validateAndBuildUiAction({
      action: plan.ui_action,
      activeRole,
      screenSnapshot
    });
    if (validatedUi?.requiresConfirmation) {
      const pending = await createPendingConfirmation({
        sessionDoc,
        toolName: 'interact_with_screen_control',
        args: { ...validatedUi.uiAction, confirmed: true },
        uiAction: validatedUi.uiAction,
        previewTitle: validatedUi.previewTitle,
        impactSummary: validatedUi.impactSummary,
        activeRole
      });
      return {
        sessionId: sessionDoc.sessionId,
        status: 'awaiting_confirmation',
        intent: plan.intent,
        language: plan.language,
        responseText: `${pending.previewTitle}. Please confirm before I perform that click.`,
        spokenText: toNaturalVoiceText(`${pending.previewTitle}. Please confirm.`),
        uiActions: [],
        confirmation: pending
      };
    }
    if (validatedUi) uiActions.push(validatedUi);
  }

  const DATA_RICH_TOOLS = new Set([
    'get_student_cnv_profile_summary',
    'get_student_learning_summary',
    'inspect_chapter_subtopics',
    'get_skill_lab_overview',
    'get_teacher_classes_and_students',
    'get_teacher_class_support_analytics',
    'get_authorized_student_profile',
    'get_approved_child_progress',
    'get_institution_overview_reports',
    'list_digital_lab_experiments',
    'open_skill_lab_workspace',
    'open_student_chapter'
  ]);

  let finalText = stepResults.length
    ? buildMultiStepReply(stepResults, plan)
    : plan.response_text;

  const needsSynthesis = allowExternalApi
    && !plan._instantAction
    && stepResults.length > 0
    && !stepResults.some((s) => s.toolName === 'explain_screen_content_with_tutor' || s.toolName === 'explain_coding_or_finance_workspace')
    && (stepResults.length > 1 || DATA_RICH_TOOLS.has(stepResults[0]?.toolName));

  if (needsSynthesis) {
    const synthesized = await synthesizeConversationalReply({
      userMessage: message,
      user,
      activeRole,
      language: plan.language,
      screenSnapshot,
      stepResults,
      recentTurns: sessionDoc.turns,
      allowExternalApi
    });
    if (synthesized) finalText = synthesized;
  } else if (
    allowExternalApi
    && plan.language
    && !['en', 'hinglish'].includes(plan.language)
  ) {
    const { detectScriptLanguage } = require('../voice/sarvamVoiceService');
    const detectedFinal = detectScriptLanguage(finalText, plan.language);
    if (detectedFinal !== plan.language && /[a-zA-Z]{4,}/.test(finalText)) {
      const detectedLlm = detectScriptLanguage(plan.response_text || '', plan.language);
      if (detectedLlm === plan.language && stepResults.length === 1 && stepResults[0]?.result?.verified !== false) {
        finalText = plan.response_text;
      } else {
        try {
          finalText = await translateSingleGoogle({
            text: finalText,
            targetLanguage: plan.language,
            sourceLanguage: 'auto'
          });
        } catch (_) {}
      }
    }
  }

  finalText = toFeminineVoiceHindi(finalText);
  const lastResult = stepResults.length ? stepResults[stepResults.length - 1].result : null;
  const primaryToolName = stepResults[0]?.toolName || plan.selected_tool || null;

  await appendSarthiTurns(sessionDoc, [
    { role: 'user', text: message, language: plan.language },
    {
      role: 'assistant',
      text: finalText,
      language: plan.language,
      toolName: primaryToolName,
      toolSuccess: lastResult ? Boolean(lastResult.verified !== false) : true,
      uiActions
    }
  ]);

  return {
    sessionId: sessionDoc.sessionId,
    status: 'completed',
    intent: plan.intent,
    language: plan.language,
    responseText: finalText,
    spokenText: toNaturalVoiceText(finalText).slice(0, 1200),
    toolUsed: primaryToolName,
    toolsUsed: stepResults.map((s) => s.toolName),
    toolResult: lastResult,
    stepResults,
    uiActions,
    confirmation: null
  };
}

/**
 * Executes a directly invoked authorized Sarthi tool or confirms a Category 3 pending operation.
 */
async function confirmAndExecuteSarthiAction({
  user,
  activeRole,
  confirmId,
  approve = true,
  req = null
}) {
  const sessionDoc = await getOrCreateSarthiSession({ userId: user._id, activeRole });
  const pending = await consumePendingConfirmation({
    sessionDoc,
    confirmId,
    activeRole,
    userId: user._id,
    req
  });

  if (!approve) {
    const cancelText = `No problem at all — I cancelled "${pending.previewTitle}". Let me know what else you'd like to do!`;
    await appendSarthiTurns(sessionDoc, [{ role: 'assistant', text: cancelText, toolName: pending.toolName, toolSuccess: false }]);
    return {
      sessionId: sessionDoc.sessionId,
      status: 'cancelled',
      responseText: cancelText,
      spokenText: cancelText,
      uiActions: []
    };
  }

  const execRes = await executeAuthorizedTool({
    toolName: pending.toolName,
    args: pending.args,
    user,
    activeRole,
    screenSnapshot: sessionDoc.screenSnapshot || {},
    confirmed: true
  });

  const doneText = execRes?.summary || `All set — "${pending.previewTitle}" has been completed! Anything else you'd like me to help with?`;
  await appendSarthiTurns(sessionDoc, [
    { role: 'assistant', text: doneText, toolName: pending.toolName, toolSuccess: Boolean(execRes?.verified), uiActions: execRes?.uiActions || [] }
  ]);

  return {
    sessionId: sessionDoc.sessionId,
    status: 'confirmed_executed',
    toolName: pending.toolName,
    toolResult: execRes,
    responseText: doneText,
    spokenText: toNaturalVoiceText(doneText),
    uiActions: execRes?.uiActions || (pending.uiAction ? [pending.uiAction] : [])
  };
}

module.exports = {
  processSarthiMessage,
  confirmAndExecuteSarthiAction
};
