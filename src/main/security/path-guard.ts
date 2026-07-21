import { constants } from 'node:fs'
import { access, lstat, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'

export type PathSecurityErrorCode =
  | 'ROOT_NOT_FOUND'
  | 'PATH_NOT_FOUND'
  | 'PATH_OUTSIDE_ROOT'
  | 'PARENT_NOT_FOUND'

export class PathSecurityError extends Error {
  readonly code: PathSecurityErrorCode

  constructor(code: PathSecurityErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'PathSecurityError'
    this.code = code
  }
}

function isWithinCanonicalRoot(canonicalRoot: string, canonicalTarget: string): boolean {
  const pathFromRoot = relative(canonicalRoot, canonicalTarget)
  return pathFromRoot === '' || (!pathFromRoot.startsWith(`..${sep}`) && pathFromRoot !== '..' && !isAbsolute(pathFromRoot))
}

async function canonicalizeRoot(root: string): Promise<string> {
  const resolvedRoot = resolve(root)

  try {
    return await realpath(resolvedRoot)
  } catch (error) {
    throw new PathSecurityError('ROOT_NOT_FOUND', '授权目录不存在或无法访问', { cause: error })
  }
}

/**
 * Resolves an existing path and verifies its real target remains under root.
 * Calling realpath on both sides prevents `..` and symlink escapes.
 */
export async function resolveExistingWithinRoot(root: string, candidate: string): Promise<string> {
  const resolvedRoot = resolve(root)
  const resolvedCandidate = isAbsolute(candidate) ? resolve(candidate) : resolve(resolvedRoot, candidate)
  const canonicalRoot = await canonicalizeRoot(resolvedRoot)
  let canonicalCandidate: string

  try {
    canonicalCandidate = await realpath(resolvedCandidate)
  } catch (error) {
    throw new PathSecurityError('PATH_NOT_FOUND', '目标路径不存在或无法访问', { cause: error })
  }

  if (!isWithinCanonicalRoot(canonicalRoot, canonicalCandidate)) {
    throw new PathSecurityError('PATH_OUTSIDE_ROOT', '目标路径超出授权目录')
  }

  return canonicalCandidate
}

/**
 * Validates a destination that may not exist yet. Its parent must already
 * exist so realpath can expose any symlink in the parent chain.
 */
export async function resolveNewPathWithinRoot(root: string, candidate: string): Promise<string> {
  const resolvedRoot = resolve(root)
  const resolvedCandidate = isAbsolute(candidate) ? resolve(candidate) : resolve(resolvedRoot, candidate)
  const canonicalRoot = await canonicalizeRoot(resolvedRoot)
  const resolvedParent = dirname(resolvedCandidate)
  let canonicalParent: string

  try {
    canonicalParent = await realpath(resolvedParent)
  } catch (error) {
    throw new PathSecurityError('PARENT_NOT_FOUND', '目标路径的父目录不存在或无法访问', { cause: error })
  }

  if (!isWithinCanonicalRoot(canonicalRoot, canonicalParent)) {
    throw new PathSecurityError('PATH_OUTSIDE_ROOT', '目标路径超出授权目录')
  }

  const canonicalCandidate = resolve(canonicalParent, resolvedCandidate.slice(resolvedParent.length + 1))
  if (!isWithinCanonicalRoot(canonicalRoot, canonicalCandidate)) {
    throw new PathSecurityError('PATH_OUTSIDE_ROOT', '目标路径超出授权目录')
  }

  try {
    await access(resolvedCandidate, constants.F_OK)
    const target = await realpath(resolvedCandidate)
    if (!isWithinCanonicalRoot(canonicalRoot, target)) {
      throw new PathSecurityError('PATH_OUTSIDE_ROOT', '目标路径超出授权目录')
    }

    const stats = await lstat(resolvedCandidate)
    if (stats.isSymbolicLink()) {
      return target
    }

    return target
  } catch (error) {
    if (error instanceof PathSecurityError) {
      throw error
    }

    const nodeError = error as NodeJS.ErrnoException
    if (nodeError.code !== 'ENOENT') {
      throw error
    }
  }

  return canonicalCandidate
}

export async function assertExistingPathWithinRoot(root: string, candidate: string): Promise<void> {
  await resolveExistingWithinRoot(root, candidate)
}

