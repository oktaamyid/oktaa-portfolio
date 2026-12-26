import { useMemo } from 'react';
import { useCollection } from './useCollection';
import { Education, Experience } from '@/lib/types';
import { sortByLatestYear } from '@/lib/utils';

export function useAboutData() {
     const { data: rawEducations, loading: loadingEducations } = useCollection<Education>('education');
     const { data: rawExperiences, loading: loadingExperiences } = useCollection<Experience>('experience');

     const educations = useMemo(() => sortByLatestYear(rawEducations), [rawEducations]);
     const experiences = useMemo(() => sortByLatestYear(rawExperiences), [rawExperiences]);

     return {
          educations,
          experiences,
          loading: loadingEducations || loadingExperiences
     };
}
