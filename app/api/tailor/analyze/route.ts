import { NextRequest, NextResponse } from 'next/server';
import { 
  parseResumeText, 
  extractJobDescription, 
  calculateMatchScore, 
  analyzeResumeGaps 
} from '../../../../lib/llm';
import { MAX_INPUT_CHARS, rateLimit } from '../../../../lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const { resumeText, jobDescription } = await request.json();

    if (!resumeText || !resumeText.trim()) {
      return NextResponse.json(
        { error: 'Resume context is required.' },
        { status: 400 }
      );
    }

    if (!jobDescription || !jobDescription.trim()) {
      return NextResponse.json(
        { error: 'Job description text is required.' },
        { status: 400 }
      );
    }

    if (resumeText.length > MAX_INPUT_CHARS || jobDescription.length > MAX_INPUT_CHARS) {
      return NextResponse.json(
        { error: `Resume and job description are limited to ${MAX_INPUT_CHARS} characters each.` },
        { status: 413 }
      );
    }

    // Counted only now, so rejected requests cannot use up the limit.
    const limited = rateLimit(request);
    if (limited) return limited;

    // The two extractions are independent, as are scoring and gap analysis,
    // so each pair runs concurrently.
    const [originalResume, targetJobDescription] = await Promise.all([
      parseResumeText(resumeText),
      extractJobDescription(jobDescription),
    ]);

    const [originalScore, identifiedGaps] = await Promise.all([
      calculateMatchScore(originalResume, targetJobDescription),
      analyzeResumeGaps(originalResume, targetJobDescription),
    ]);

    return NextResponse.json({
      originalResume,
      targetJobDescription,
      originalScore,
      identifiedGaps
    });
  } catch (error) {
    console.error('Tailor analysis endpoint failure:', error);
    return NextResponse.json(
      { error: (error as Error).message || 'Internal failure during resume analysis.' },
      { status: 500 }
    );
  }
}
