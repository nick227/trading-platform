import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { RangeBand, tidyNumbers } from '../kit'

describe('research kit', () => {
  it('draws the range band with the observed close and describes it for screen readers', () => {
    render(<RangeBand lower={123.04} upper={156.41} anchor={140} observed={160.2} result="fail" label="NVDA week" />)
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('NVDA week: 80% range 123.0 to 156.4, price when set 140.0, closed at 160.2 (outside)')
  })
  it('draws a pending band dashed and refuses invalid bounds', () => {
    const { container } = render(<RangeBand lower={10} upper={12} />)
    expect(container.querySelector('.rk-band__range--pending')).toBeTruthy()
    expect(render(<RangeBand lower={12} upper={10} />).container.innerHTML).toBe('')
  })
  it('tidies raw floats', () => expect(tidyNumbers('VIX 21.670000076293945, price 1234.56789')).toBe('VIX 21.67, price 1234.6'))
})
