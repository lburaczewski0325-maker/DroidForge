import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { synthesizeFallbackApp } from './fallbackSynthesizer';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface SynthesizedAndroidApp {
  appName: string;
  packageName: string;
  description: string;
  themeColor: string;
  accentColor: string;
  permissions: string[];
  kotlinActivityCode: string;
  kotlinScreenCode: string;
  runtimeHtml: string;
  changeSummary: string;
}

const APP_SYNTHESIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    appName: { type: Type.STRING, description: 'Clean display name of the Android app (2-4 words).' },
    packageName: {
      type: Type.STRING,
      description: 'Valid reverse-DNS Android package name like com.droidforge.expensetracker',
    },
    description: { type: Type.STRING, description: 'Concise 1-2 sentence app summary.' },
    themeColor: { type: Type.STRING, description: 'Hex primary background/brand color like #0F172A' },
    accentColor: { type: Type.STRING, description: 'Hex accent color like #2563EB' },
    permissions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Minimal required Android permissions (e.g. android.permission.VIBRATE if haptics used).',
    },
    runtimeHtml: {
      type: Type.STRING,
      description: 'Complete self-contained single-file HTML5 + CSS + vanilla JS Material 3 mobile application for Android WebView (file:///android_asset/app.html). Must work 100% offline with zero external CDN links, responsive mobile layout (touch targets >= 44px), localStorage persistence, smooth interactive state, and full functionality matching the user prompt.',
    },
    changeSummary: {
      type: Type.STRING,
      description: 'Short summary of features built or updated in this release.',
    },
  },
  required: [
    'appName',
    'description',
    'themeColor',
    'accentColor',
    'runtimeHtml',
    'changeSummary',
  ],
};

function sanitizeGeneratedPackageName(raw: string, fallbackName: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.|\.$/g, '');
  if (/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(cleaned)) {
    return cleaned;
  }
  const slug = fallbackName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'mobileapp';
  return `com.droidforge.${slug}`;
}

export async function synthesizeAndroidAppFromPrompt(params: {
  prompt: string;
  appName?: string;
  packageName?: string;
  targetSdk: number;
  existingApp?: {
    appName: string;
    packageName: string;
    description: string;
    runtimeHtml: string;
    promptHistory: string[];
  };
}): Promise<SynthesizedAndroidApp> {
  let ai: GoogleGenAI | null = null;
  try {
    ai = getAiClient();
  } catch {
    return synthesizeFallbackApp(params);
  }

  const isUpdate = !!params.existingApp;
  const systemInstruction = `You are a Principal Android & Mobile Systems Architect.
Build high-craft, crash-free, security-hardened native Android applications targeting Android API ${params.targetSdk} (Android 15/16 and Samsung One UI).

Strict Engineering & Security Rules:
1. Principle of least privilege: only include Android permissions genuinely required by the prompt (e.g. android.permission.VIBRATE for haptics). Never request dangerous permissions.
2. Zero hardcoded secrets, API keys, or cleartext HTTP URLs.
3. For runtimeHtml (executed inside hardened Android WebView at file:///android_asset/app.html):
   - Must be 100% self-contained single HTML document with embedded <style> and <script>.
   - NEVER reference external CDNs (no Tailwind CDN, no Google Fonts, no external JS/images).
   - Design for mobile touch ergonomics: >= 44px tap targets, safe padding, clear Material 3 typography, crisp light/dark contrast, zero horizontal overflow, and persistent state in localStorage.
   - Implement REAL interactive features, forms, calculations, filters, and state—never placeholder "Coming Soon" buttons or dummy alerts (do not use window.alert/confirm/prompt; use clean inline modals/banners).`;

  const userContent = isUpdate
    ? `Update the existing Android application "${params.existingApp!.appName}" (${params.existingApp!.packageName}).
Previous description: ${params.existingApp!.description}
Previous feature history:
${params.existingApp!.promptHistory.map((p, i) => `${i + 1}. ${p}`).join('\n')}

Requested new features / updates:
${params.prompt}

Preserve all existing working features and localStorage keys while seamlessly integrating the new requested features into the complete updated runtimeHtml.
Keep packageName as "${params.existingApp!.packageName}".`
    : `Build a complete native Android application from this specification:
${params.prompt}
${params.appName ? `\nPreferred App Name: ${params.appName}` : ''}
${params.packageName ? `\nPreferred Package Name: ${params.packageName}` : ''}`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: userContent,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: APP_SYNTHESIS_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    let rawText = response.text?.trim();
    if (!rawText && response.candidates?.[0]?.content?.parts) {
      rawText = response.candidates[0].content.parts
        .filter((p) => typeof p.text === 'string' && !p.thought)
        .map((p) => p.text)
        .join('')
        .trim();
    }

    if (!rawText) {
      return synthesizeFallbackApp(params);
    }

    const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    let parsed: Partial<SynthesizedAndroidApp>;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return synthesizeFallbackApp(params);
    }

    const finalName = (params.appName?.trim() || parsed.appName || 'DroidForge App').slice(0, 48);
    const finalPkg = params.existingApp
      ? params.existingApp.packageName
      : sanitizeGeneratedPackageName(params.packageName?.trim() || parsed.packageName || '', finalName);

    const safeHtml = (parsed.runtimeHtml || '')
      .replace(/<script[^>]+src\s*=\s*["']https?:\/\/[^"']+["'][^>]*>\s*<\/script>/gi, '')
      .replace(/<link[^>]+href\s*=\s*["']https?:\/\/[^"']+["'][^>]*>/gi, '');

    if (!safeHtml || safeHtml.length < 50) {
      return synthesizeFallbackApp(params);
    }

    const safePermissions = Array.isArray(parsed.permissions)
      ? parsed.permissions.filter((p) => typeof p === 'string' && /^android\.permission\.[A-Z0-9_]+$/.test(p))
      : [];

    const defaultActivityCode = `package ${finalPkg}

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.webkit.WebSettings
import android.webkit.WebView

class MainActivity : Activity() {
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val webView = WebView(this)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        webView.loadUrl("file:///android_asset/app.html")
        setContentView(webView)
    }
}
`;

    const defaultScreenCode = `package ${finalPkg}.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun AppScaffold() {
    MaterialTheme {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(modifier = Modifier.padding(20.dp)) {
                Text("${finalName}", style = MaterialTheme.typography.headlineMedium)
                Spacer(Modifier.height(8.dp))
                Text("${parsed.description || 'Native Android Application'}", style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}
`;

    return {
      appName: finalName,
      packageName: finalPkg,
      description: parsed.description?.trim() || `Native Android application engineered for ${finalName}.`,
      themeColor: parsed.themeColor?.trim() || '#0F172A',
      accentColor: parsed.accentColor?.trim() || '#2563EB',
      permissions: safePermissions,
      kotlinActivityCode: parsed.kotlinActivityCode?.trim() || defaultActivityCode,
      kotlinScreenCode: parsed.kotlinScreenCode?.trim() || defaultScreenCode,
      runtimeHtml: safeHtml,
      changeSummary: parsed.changeSummary?.trim() || (params.existingApp ? `Updated with: ${params.prompt}` : 'Initial native APK release'),
    };
  } catch {
    return synthesizeFallbackApp(params);
  }
}
