import { PropsWithChildren } from "react";
import "./styles/Landing.css";
import { usePortfolio } from "../context/PortfolioContext";

const Landing = ({ children }: PropsWithChildren) => {
  const { portfolio } = usePortfolio();
  const nameParts = portfolio.developer.fullName.split(" ");
  const firstName = nameParts[0] || portfolio.developer.name;
  const lastName = nameParts.slice(1).join(" ") || "";
  const heroPrimary = portfolio.developer.heroRolePrimary || "Electronics Engineer";
  const heroSecondary = portfolio.developer.heroRoleSecondary || "AI & Software Enthusiast";

  return (
    <>
      <div className="landing-section" id="landingDiv">
        <div className="landing-container">
          <div className="landing-intro">
            <h2>Hello! I'm</h2>
            <h1>
              {firstName.toUpperCase()}
              {' '}
              <br />
              {lastName && <span>{lastName.toUpperCase()}</span>}
            </h1>
          </div>
          <div className="landing-info">
            <h3>An</h3>
            <h2 className="landing-info-h2">
              <div className="landing-h2-1">{heroPrimary}</div>
            </h2>
            <h2>
              <div className="landing-h2-info">{heroSecondary}</div>
            </h2>
          </div>
          {/* Mobile photo - shows only on mobile when 3D character is hidden */}
          <div className="mobile-photo">
            <picture>
              <source media="(max-width: 768px)" srcSet="/images/dilip_standing_mobile.webp" type="image/webp" />
              <source srcSet="/images/dilip_standing.webp" type="image/webp" />
              <img
                src="/images/dilip_standing_mobile.webp"
                alt={portfolio.developer.fullName}
                width="260"
                height="462"
                loading="eager"
                fetchPriority="high"
                decoding="async"
              />
            </picture>
          </div>
        </div>
        {children}
      </div>
    </>
  );
};

export default Landing;
