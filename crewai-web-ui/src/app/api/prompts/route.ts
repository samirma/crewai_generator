import { NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';

const promptsFilePath = path.join(process.cwd(), 'public', 'prompts.json');

type SavedPrompt = { title: string; prompt: string };

/** prompts.json is gitignored, so a fresh clone has none: treat a missing file as an empty list. */
async function readPrompts(): Promise<SavedPrompt[]> {
  try {
    return JSON.parse(await fs.readFile(promptsFilePath, 'utf-8'));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
}

export async function GET() {
  try {
    return NextResponse.json(await readPrompts());
  } catch {
    return NextResponse.json({ error: 'Failed to read prompts' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { title, prompt } = await request.json();
    const prompts = await readPrompts();
    prompts.push({ title, prompt });
    await fs.writeFile(promptsFilePath, JSON.stringify(prompts, null, 2));
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Failed to save prompt' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { title } = await request.json();
    const prompts = (await readPrompts()).filter(p => p.title !== title);
    await fs.writeFile(promptsFilePath, JSON.stringify(prompts, null, 2));
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Failed to delete prompt' }, { status: 500 });
  }
}
