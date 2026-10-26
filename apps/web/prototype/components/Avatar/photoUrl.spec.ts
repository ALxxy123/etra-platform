import { describe, expect, it } from 'vitest'
import { photoUrlAt } from './photoUrl'

describe('photoUrlAt', () => {
  it('asks Google for the size the view needs', () => {
    expect(photoUrlAt('https://lh3.googleusercontent.com/a/ACg8ocK=s96-c', 800)).toBe(
      'https://lh3.googleusercontent.com/a/ACg8ocK=s800-c',
    )
    expect(photoUrlAt('https://lh3.googleusercontent.com/-x/AAA/s96-c/photo.jpg', 192)).toBe(
      'https://lh3.googleusercontent.com/-x/AAA/s192-c/photo.jpg',
    )
    expect(photoUrlAt('https://lh3.googleusercontent.com/a/ACg8ocK', 800)).toBe(
      'https://lh3.googleusercontent.com/a/ACg8ocK=s800-c',
    )
  })

  it('leaves our own uploads untouched', () => {
    const own = 'https://cdn.etra.sa/avatars/u1.webp'
    expect(photoUrlAt(own, 800)).toBe(own)
    expect(photoUrlAt('/mentors/hadeel-alhazmi.webp', 800)).toBe('/mentors/hadeel-alhazmi.webp')
  })
})
