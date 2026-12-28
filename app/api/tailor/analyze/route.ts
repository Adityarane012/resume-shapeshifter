import { NextRequest, NextResponse } from 'next/server';
import { 
  parseResumeText, 
  extractJobDescription, 
  calculateMatchScore, 
  analyzeResumeGaps 
} from '../../../../lib/llm';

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
