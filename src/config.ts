import defaultPortfolioData from "./data/defaultPortfolio.json";

export interface ProjectItem {
  id: number;
  title: string;
  category: string;
  technologies: string;
  image: string;
  description: string;
  link?: string;
  downloadUrl?: string;
  downloadLabel?: string;
  githubUrl?: string;
}

export interface ExperienceItem {
  position: string;
  company: string;
  period: string;
  location: string;
  description: string;
  responsibilities: string[];
  technologies: string[];
}

export interface SkillGroup {
  title: string;
  description: string;
  details: string;
  tools: string[];
}

export interface TechStackItem {
  name: string;
  icon: string;
  url: string;
}

export interface PortfolioData {
  developer: {
    name: string;
    fullName: string;
    title: string;
    heroRolePrimary?: string;
    heroRoleSecondary?: string;
    description: string;
  };
  social: {
    github: string;
    email: string;
    location: string;
  };
  about: {
    title: string;
    description: string;
    instagramReelId?: string;
    youtubeVideoId?: string;
  };
  experiences: ExperienceItem[];
  projects: ProjectItem[];
  contact: {
    email: string;
    github: string;
    linkedin: string;
    twitter: string;
    facebook: string;
    instagram: string;
    youtube: string;
  };
  skills: {
    develop: SkillGroup;
    design: SkillGroup;
  };
  techStack?: TechStackItem[];
}

export const defaultConfig: PortfolioData = defaultPortfolioData as PortfolioData;
export const config: PortfolioData = defaultConfig;
